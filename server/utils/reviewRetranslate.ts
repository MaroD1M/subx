import { useDb } from './db'
import { ConfigService } from './config'
import { SubtitleService } from './subtitle'
import { translateChunkWithRetry, withTranslationSessionLock } from './taskTranslate'
import { createProvider, normalizeProviderType } from './providers/registry'
import { TRANSLATION_CONTEXT_WINDOW } from './translation'
import { STYLE_PRESETS } from '~~/shared/stylePresets'
import { apiError } from './apiError'
import { GlossaryService } from './glossary'
import { ReviewVersionService } from './reviewVersions'

export interface ReviewProviderOverride {
  type: string
  apiKey: string
  baseUrl?: string
  model: string
}

export interface ReviewRetranslateOptions {
  taskId: string
  subtitleIds: string[]
  onProgress?: (completed: number, total: number) => void
  providerOverride?: ReviewProviderOverride
  persist?: boolean
  sessionId?: string
}

export interface ReviewRetranslateResult {
  chunks: number
  entries: any[]
  updated: number
  requested: number
  found: number
  missing: string[]
  failed: string[]
  partial: boolean
}

export async function runReviewRetranslate(options: ReviewRetranslateOptions): Promise<ReviewRetranslateResult> {
  const { taskId, subtitleIds, onProgress, providerOverride, persist = true } = options
  const db = useDb()
  const task = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId) as any
  if (!task) {
    throw apiError(404, 'Task not found')
  }
  if (!['done', 'error', 'review'].includes(String(task.status))) {
    throw apiError(409, String(task.status) === 'cancelled' ? '任务已取消，无法重新翻译' : '任务仍在运行，暂时无法重新翻译')
  }

  const allRows = db.prepare(`
    SELECT subtitle_id, start_time, end_time, original_text, translated_text, final_text, review_status, review_reasons
    FROM task_review_entries
    WHERE task_id = ?
    ORDER BY sort_order ASC, CAST(subtitle_id AS INTEGER) ASC
  `).all(taskId) as any[]

  const requestedIds = Array.from(new Set(subtitleIds.map(String).filter(Boolean)))
  const allIdSet = new Set(allRows.map(row => String(row.subtitle_id)))
  const selectedIdSet = new Set(requestedIds)
  const rows = allRows.filter(row => selectedIdSet.has(String(row.subtitle_id)))
  const missing = requestedIds.filter(id => !allIdSet.has(id))

  if (!allRows.length) {
    throw apiError(404, 'No review entries found')
  }

  if (!rows.length) {
    db.prepare("INSERT INTO task_logs (task_id, step, category, level, message, created_at) VALUES (?, 'review', 'translation', 'warn', ?, datetime('now'))")
      .run(taskId, `[核对重译] 未找到可重译字幕（请求 ${requestedIds.length} 条，缺失 ${missing.length} 条），已跳过。`)
    return { chunks: 0, entries: [], updated: 0, requested: requestedIds.length, found: 0, missing, failed: [], partial: false }
  }

  const config = await ConfigService.getConfig(true)
  db.prepare("INSERT INTO task_logs (task_id, step, category, level, message, created_at) VALUES (?, 'review', 'translation', 'info', ?, datetime('now'))")
    .run(taskId, '[核对重译] 已开始重新翻译 ' + rows.length + ' 条字幕'
      + (missing.length ? `（请求 ${requestedIds.length} 条，${missing.length} 条缺失已跳过）` : '')
      + '，本次将直接请求模型并跳过任务级缓存。')

  const providerType = normalizeProviderType(providerOverride?.type || (config as any).providerType)
  const providerModel = providerOverride?.model || task.model
  const sessionId = options.sessionId || `subx-review-${taskId}`
  const provider = createProvider({
    type: providerType,
    apiKey: providerOverride?.apiKey ?? config.apiKey,
    baseUrl: providerOverride?.baseUrl ?? config.apiBaseUrl,
    model: providerModel,
    sessionId
  })

  const selectedEntries = rows.map(row => ({
    id: String(row.subtitle_id),
    startTime: row.start_time,
    endTime: row.end_time,
    text: row.original_text,
    translatedText: row.translated_text ?? ''
  }))

  const allStylePresets = [...STYLE_PRESETS, ...(Array.isArray(config.customStylePresets) ? config.customStylePresets : [])]
  const stylePrompt = String(task.style_prompt || allStylePresets.find(preset => preset.id === task.style_preset)?.prompt || '')
  const translationContext = {
    title: task.content_title || '',
    background: task.content_background || '',
    instructions: task.custom_instructions || ''
  }
  const maxRetries = Number(config.maxRetries || 3)
  const chunkSize = Math.max(100, Math.min(Number(config.chunkSize) || 2000, 3000))
  const chunks = SubtitleService.chunkByTokens(selectedEntries as any, chunkSize)
  onProgress?.(0, rows.length)
  const allResults: any[] = []
  const failedIdSet = new Set<string>()
  let processedEntries = 0

  for (let index = 0; index < chunks.length; index++) {
    const chunk = chunks[index]!
    const chunkRowIndexes = chunk
      .map(entry => allRows.findIndex(row => String(row.subtitle_id) === String(entry.id)))
      .filter(rowIndex => rowIndex >= 0)
    const firstIndex = chunkRowIndexes.length ? Math.min(...chunkRowIndexes) : -1
    const lastIndex = chunkRowIndexes.length ? Math.max(...chunkRowIndexes) : -1
    const previousContext = firstIndex > 0
      ? allRows.slice(Math.max(0, firstIndex - TRANSLATION_CONTEXT_WINDOW), firstIndex).map(row => ({
          id: String(row.subtitle_id),
          startTime: row.start_time,
          endTime: row.end_time,
          text: row.original_text,
          translatedText: row.final_text ?? row.translated_text ?? row.original_text
        }))
      : []
    const nextContext = lastIndex >= 0
      ? allRows.slice(lastIndex + 1, lastIndex + 1 + TRANSLATION_CONTEXT_WINDOW).map(row => ({
          id: String(row.subtitle_id),
          startTime: row.start_time,
          endTime: row.end_time,
          text: row.original_text,
          translatedText: ''
        }))
      : []

    const result = await withTranslationSessionLock(sessionId, () => translateChunkWithRetry(
      provider,
      chunk as any,
      task.target_lang,
      GlossaryService.resolve(task.series_key || '', { configGlossary: config.glossary || {}, targetLanguage: task.target_lang }),
      previousContext as any,
      providerModel,
      taskId,
      index,
      stylePrompt,
      maxRetries,
      undefined,
      false,
      false,
      `核对重译块 #${index + 1}`,
      undefined,
      translationContext,
      nextContext as any
    ))
    const diagnostics: any = (result as any).diagnostics
    const resultById = new Map<string, any>(result.entries.map((item: any) => [String(item.id), item]))
    const missingDiagnosticIds = new Set<string>(Array.isArray(diagnostics?.missingIds)
      ? diagnostics.missingIds.map((id: any) => String(id))
      : [])
    const fallbackCount = Number(diagnostics?.fallbackCount || 0)
    const reviewDiagnosticIds = new Set<string>(Array.isArray(diagnostics?.reviewIds)
      ? diagnostics.reviewIds.map((id: any) => String(id))
      : [])
    for (const entry of chunk) {
      const id = String(entry.id)
      const translatedText = String(resultById.get(id)?.translatedText ?? '')
      const sourceText = String(entry.text ?? '')
      const sameAsSource = SubtitleService.normalizeComparisonText(translatedText) === SubtitleService.normalizeComparisonText(sourceText)
      const hasChangedTranslation = Boolean(translatedText) && translatedText !== sourceText && !sameAsSource
      const isFallback = fallbackCount > 0 && !hasChangedTranslation
      const unresolvedMissing = missingDiagnosticIds.has(id) && !hasChangedTranslation
      // Keep the previous translation when the model echoed the source or
      // produced a contaminated/shifted result flagged by diagnostics.
      if (isFallback || unresolvedMissing || reviewDiagnosticIds.has(id)) failedIdSet.add(id)
    }
    allResults.push(...result.entries)
    processedEntries += chunk.length
    onProgress?.(processedEntries, rows.length)
  }

  const repaired = SubtitleService.repairTranslatedEntries(allResults as any, task.target_lang, task.output_mode || 'translated')
  const reviewedResults = repaired.entries

  const issues = SubtitleService.validateTranslatedEntries(reviewedResults as any, task.target_lang)
  const issueMap = new Map<string, string[]>()
  for (const issue of issues) {
    const list = issueMap.get(String(issue.id)) || []
    list.push(issue.reason)
    issueMap.set(String(issue.id), list)
  }

  if (persist) {
    try {
      ReviewVersionService.snapshot(taskId, {
        kind: 'save',
        label: '重译前',
        source: 'system',
        model: task.model,
        providerType: String(config.providerType || 'openai-compatible'),
        skipIfSame: true
      })
    } catch { /* version snapshots are best effort */ }
  }

  const stmt = db.prepare(`
    UPDATE task_review_entries
    SET translated_text = ?, final_text = ?, review_status = ?, review_reasons = ?, quality_score = NULL, quality_issues = '[]', edited = 0, updated_at = datetime('now')
    WHERE task_id = ? AND subtitle_id = ?
  `)

  const oldById = new Map<string, any>(allRows.map(row => [String(row.subtitle_id), row]))
  const updated: any[] = reviewedResults.map((entry: any) => {
    const subtitleId = String(entry.id)
    const oldRow = oldById.get(subtitleId)
    if (failedIdSet.has(subtitleId)) {
      return {
        subtitleId,
        translatedText: oldRow?.translated_text ?? '',
        finalText: oldRow?.final_text ?? oldRow?.translated_text ?? '',
        reviewStatus: String(oldRow?.review_status || 'fallback_original'),
        reviewReasons: Array.from(new Set([...(Array.isArray(oldRow?.review_reasons) ? oldRow.review_reasons : []), 'model_fallback'])),
        failed: true
      }
    }
    const reasons = issueMap.get(subtitleId) || []
    const status = reasons.length === 0
      ? (SubtitleService.normalizeComparisonText(entry.translatedText) === SubtitleService.normalizeComparisonText(entry.text) ? 'accepted_same' : 'translated')
      : 'needs_review'
    return {
      subtitleId,
      translatedText: entry.translatedText ?? '',
      finalText: entry.translatedText ?? '',
      reviewStatus: status,
      reviewReasons: reasons,
      failed: false
    }
  })
  const successCount = updated.filter((entry: any) => !entry.failed).length
  let updatedCount = 0
  if (persist) {
    db.exec('BEGIN')
    try {
      for (const entry of updated) {
        if (entry.failed) continue
        const info = stmt.run(
          entry.translatedText,
          entry.finalText,
          entry.reviewStatus,
          JSON.stringify(entry.reviewReasons),
          taskId,
          entry.subtitleId
        )
        updatedCount += Number(info.changes || 0)
      }
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
      throw error
    }
  } else {
    // A/B previews do not persist rows, but the caller still needs an exact
    // success count for job progress/status.
    updatedCount = successCount
  }
  const failed = Array.from(failedIdSet)
  const partial = failed.length > 0

  db.prepare("INSERT INTO task_logs (task_id, step, category, level, message, created_at) VALUES (?, 'review', 'translation', ?, ?, datetime('now'))")
    .run(
      taskId,
      partial ? 'warn' : 'info',
      `[核对重译] 已按 ${chunks.length} 个分块重新翻译 ${updatedCount} 条字幕（请求 ${requestedIds.length} 条，找到 ${rows.length} 条，成功 ${updatedCount} 条，失败 ${failed.length} 条，缺失 ${missing.length} 条）${partial ? '；失败条目已保留旧译文' : ''}。`
    )

  if (persist) {
    try {
      ReviewVersionService.snapshot(taskId, {
        kind: 'retranslate',
        label: `AI 重译 ${updated.length} 条`,
        source: 'system',
        model: providerModel,
        providerType: String(providerType)
      })
    } catch { /* version snapshots are best effort */ }
  }

  return {
    chunks: chunks.length,
    entries: updated,
    updated: updatedCount,
    requested: requestedIds.length,
    found: rows.length,
    missing,
    failed,
    partial
  }
}
