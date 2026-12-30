import { apiError } from '../../../utils/apiError'
import { copyFileSync, existsSync, readdirSync, unlinkSync } from 'fs'
import { basename, dirname, join } from 'path'
import { useDb } from '../../../utils/db'
import { ConfigService } from '../../../utils/config'
import { SubtitleService } from '../../../utils/subtitle'
import { getMediaRoot, resolveMediaPath } from '../../../utils/mediaRoots'
import { buildSubtitleOutputName, isSafeOutputSuffix } from '../../../utils/outputNaming'
import { resolveStoredSourceLanguageTag } from '../../../utils/sourceLanguage'
import { isPathInside } from '../../../utils/pathSafety'
import { acquireOutputLocks } from '../../../utils/outputLock'
import { parseBody, reviewExportSchema } from '../../../utils/validation'
import { TaskService } from '../../../utils/task'
import { normalizeSubtitleStyle } from '~~/shared/subtitleStyles'
import { TranslationMemoryService } from '../../../utils/translationMemory'
import { buildChineseVariantEntries, buildChineseVariantPaths, chineseVariantTarget } from '../../../utils/chineseVariant'
import { CostService } from '../../../utils/cost'
import { ReviewVersionService } from '../../../utils/reviewVersions'

function backupExistingOutput(outputPath: string): string {
  if (!existsSync(outputPath)) return ''
  const dir = dirname(outputPath)
  const prefix = `.${basename(outputPath)}.subx-backup-`
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = join(dir, `${prefix}${stamp}`)
  copyFileSync(outputPath, backupPath)
  try {
    const backups = readdirSync(dir)
      .filter(name => name.startsWith(prefix))
      .sort()
    for (const name of backups.slice(0, Math.max(0, backups.length - 5))) {
      unlinkSync(join(dir, name))
    }
  } catch { /* backup retention is best effort */ }
  return backupPath
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw apiError(400, 'Task ID is required')
  }

  const body = await parseBody(event, reviewExportSchema)
  const db = useDb()
  const task = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(id) as any
  if (!task) {
    throw apiError(404, 'Task not found')
  }

  const rows = db.prepare(`
    SELECT subtitle_id, start_time, end_time, original_text, translated_text, final_text
    FROM task_review_entries
    WHERE task_id = ?
    ORDER BY sort_order ASC, CAST(subtitle_id AS INTEGER) ASC, id ASC
  `).all(id) as any[]

  if (!rows.length) {
    throw apiError(400, 'No review entries found')
  }

  const config = await ConfigService.getConfig()
  const inputPath = await resolveMediaPath(task.file_path, task.root_id)
  const root = await getMediaRoot(task.root_id)
  const requestedFormat = String(body.subtitleFormat || task.subtitle_format || 'srt').toLowerCase()
  const subtitleFormat = ['srt', 'ass', 'vtt', 'ttml', 'both'].includes(requestedFormat) ? requestedFormat : 'srt'
  const requestedOutputMode = String(body.outputMode || task.output_mode || 'translated')
  const storedStyle = (() => {
    try { return task.subtitle_style_json ? JSON.parse(task.subtitle_style_json) : undefined } catch { return undefined }
  })()
  const requestedStyle = normalizeSubtitleStyle(body.subtitleStyle || body.subtitleStylePreset || storedStyle || task.subtitle_style_preset || 'bilingual_simple', requestedOutputMode)
  const sourceLanguage = resolveStoredSourceLanguageTag(task)
  const outputSuffix = requestedOutputMode === 'original' ? sourceLanguage : String(task.target_lang || '')
  if (!['srt', 'ass', 'vtt', 'ttml', 'both'].includes(subtitleFormat) || !isSafeOutputSuffix(outputSuffix)) {
    throw apiError(400, '导出格式或目标语言不合法')
  }

  const outputPath = join(dirname(inputPath), buildSubtitleOutputName(task.file_path, {
    sourceType: task.source_type,
    outputMode: requestedOutputMode,
    targetLanguage: String(task.target_lang || ''),
    sourceLanguage,
    subtitleFormat
  }))
  const expandOutputPaths = (candidate: string) => subtitleFormat === 'both'
    ? [`${candidate.replace(/\.[^.]+$/, '')}.srt`, `${candidate.replace(/\.[^.]+$/, '')}.ass`]
    : [candidate]
  const outputPaths = expandOutputPaths(outputPath)
  if (outputPaths.includes(inputPath)) {
    throw apiError(400, '输出路径与源文件冲突，请更改输出设置')
  }
  if (outputPaths.some(candidate => !isPathInside(root.path, candidate))) {
    throw apiError(400, '输出路径超出媒体库范围')
  }

  const sourceSubtitlePath = task.source_type === 'external'
    ? await resolveMediaPath(String(task.source_subtitle_path || task.file_path), task.root_id)
    : (existsSync(join(process.cwd(), 'temp', `${id}.srt`)) ? join(process.cwd(), 'temp', `${id}.srt`) : '')

  const entries = rows.map(row => ({
    id: String(row.subtitle_id),
    startTime: row.start_time,
    endTime: row.end_time,
    text: row.original_text,
    translatedText: row.final_text || row.translated_text || row.original_text
  }))

  const variantPaths = config.chineseVariantOutputEnabled === true && requestedOutputMode !== 'original'
    ? buildChineseVariantPaths(outputPath, String(task.target_lang || ''))
    : []
  const variantOutputPaths = variantPaths.flatMap(expandOutputPaths)
  const plannedOutputPaths = [...outputPaths, ...variantOutputPaths]
  if (variantOutputPaths.some(candidate => candidate === inputPath || candidate === sourceSubtitlePath)) {
    throw apiError(400, '简繁变体输出路径与源字幕冲突，请更改输出设置')
  }
  if (variantOutputPaths.some(candidate => !isPathInside(root.path, candidate))) {
    throw apiError(400, '简繁变体输出路径超出媒体库范围')
  }
  const releaseOutputLock = acquireOutputLocks(plannedOutputPaths.filter(Boolean))
  const outputLanguage = requestedOutputMode === 'original'
    ? sourceLanguage
    : String(task.target_lang || '')
  const variantLanguage = chineseVariantTarget(String(task.target_lang || '')) || String(task.target_lang || '')
  try {
    let backupPath = ''
    for (const candidate of outputPaths) {
      const backup = backupExistingOutput(candidate)
      if (!backupPath && backup) backupPath = backup
    }
    const savedPath = await SubtitleService.writeSubtitle(
      entries as any,
      outputPath,
      requestedOutputMode as any,
      subtitleFormat as any,
      requestedStyle.presetId,
      body.bilingualLayout || task.bilingual_layout || 'translated_first',
      sourceSubtitlePath,
      requestedStyle,
      outputLanguage
    )
    if (variantPaths.length) {
      const variantEntries = buildChineseVariantEntries(entries as any, String(task.target_lang || ''))
      for (const variantPath of variantPaths) {
        await SubtitleService.writeSubtitle(
          variantEntries as any,
          variantPath,
          requestedOutputMode as any,
          subtitleFormat as any,
          requestedStyle.presetId,
          body.bilingualLayout || task.bilingual_layout || 'translated_first',
          sourceSubtitlePath,
          requestedStyle,
          variantLanguage
        )
      }
    }

    db.prepare(`
      UPDATE tasks
      SET output_path = ?, subtitle_format = ?, output_mode = ?, subtitle_style_preset = ?,
          subtitle_style_json = ?, bilingual_layout = ?, updated_at = datetime('now')
      WHERE task_id = ?
    `).run(
      savedPath,
      subtitleFormat,
      requestedOutputMode,
      requestedStyle.presetId,
      JSON.stringify(requestedStyle),
      body.bilingualLayout || task.bilingual_layout || 'translated_first',
      id
    )
    await TaskService.updateStatus(id, 'done', 100, {
      error: null,
      stepProgress: 100,
      stepMessage: '核对导出完成',
      log: '字幕核对完成，已导出最终文件。'
    })
    try { TranslationMemoryService.learnFromReviewTask(id) } catch { /* memory learning is best-effort */ }
    try {
      const auth = event.context.auth as { name?: string } | undefined
      ReviewVersionService.snapshot(id, {
        kind: 'export',
        label: '导出结果',
        source: 'user',
        createdBy: auth?.name || '',
        skipIfSame: true,
        settings: {
          outputMode: requestedOutputMode,
          subtitleFormat,
          subtitleStylePreset: requestedStyle.presetId,
          subtitleStyleJson: JSON.stringify(requestedStyle),
          bilingualLayout: body.bilingualLayout || task.bilingual_layout || 'translated_first'
        }
      })
    } catch { /* version snapshots must not block export */ }
    await CostService.recordTaskCost(id)

    return { success: true, outputPath: savedPath, backupPath, variantPaths }
  } finally {
    releaseOutputLock()
  }
})
