import { apiError } from '../../../utils/apiError'
import { useDb } from '../../../utils/db'
import { SubtitleService } from '../../../utils/subtitle'
import { normalizeSubtitleStyle } from '~~/shared/subtitleStyles'
import { resolveStoredSourceLanguageTag } from '../../../utils/sourceLanguage'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw apiError(400, 'Task ID is required')
  }

  const query = getQuery(event)
  const requestedFormat = String(query.format || 'srt').toLowerCase()
  const format = ['srt', 'ass', 'vtt', 'ttml'].includes(requestedFormat) ? requestedFormat : 'srt'
  const requestedBilingualLayout = String(query.bilingualLayout || '')
  const requestedOutputMode = String(query.outputMode || '')
  const requestedStylePreset = String(query.subtitleStylePreset || '')
  const requestedStyle = (() => {
    try { return query.subtitleStyle ? JSON.parse(String(query.subtitleStyle)) : undefined } catch { return undefined }
  })()
  const db = useDb()
  const task = db.prepare('SELECT output_mode, subtitle_style_preset, subtitle_style_json, bilingual_layout, target_lang, source_lang, source_type, source_subtitle_path, file_path FROM tasks WHERE task_id = ?').get(id) as any
  const rows = db.prepare(`
    SELECT subtitle_id, start_time, end_time, original_text, translated_text, final_text
    FROM task_review_entries
    WHERE task_id = ?
    ORDER BY sort_order ASC, CAST(subtitle_id AS INTEGER) ASC, id ASC
  `).all(id) as any[]

  if (!rows.length) {
    return { content: '', count: 0, format }
  }

  const entries = rows.map(row => ({
    id: String(row.subtitle_id),
    startTime: row.start_time,
    endTime: row.end_time,
    text: row.original_text,
    translatedText: row.final_text || row.translated_text || row.original_text
  }))

  const rawOutputMode = String(requestedOutputMode || task?.output_mode || 'translated')
  const outputMode = (['translated', 'bilingual', 'original'].includes(rawOutputMode) ? rawOutputMode : 'translated') as any
  const bilingualLayout = (requestedBilingualLayout === 'translated_first' || requestedBilingualLayout === 'original_first') ? requestedBilingualLayout : (task?.bilingual_layout || 'translated_first')
  const outputLanguage = outputMode === 'original'
    ? resolveStoredSourceLanguageTag(task || {})
    : String(task?.target_lang || 'und')

  if (format === 'vtt') {
    return { content: SubtitleService.buildVttContent(entries as any, outputMode, bilingualLayout), count: rows.length, format }
  }

  if (format === 'ttml') {
    return { content: SubtitleService.buildTtmlContent(entries as any, outputMode, bilingualLayout, outputLanguage), count: rows.length, format }
  }

  if (format === 'ass') {
    const storedStyle = (() => {
      try { return task?.subtitle_style_json ? JSON.parse(task.subtitle_style_json) : undefined } catch { return undefined }
    })()
    const subtitleStyle = normalizeSubtitleStyle(requestedStyle || requestedStylePreset || storedStyle || task?.subtitle_style_preset || 'bilingual_simple', outputMode)
    const content = subtitleStyle.presetId !== 'inherit'
      ? SubtitleService.buildStyledAssContent(entries as any, outputMode, bilingualLayout, subtitleStyle)
      : SubtitleService.buildAssContent(
          entries as any,
          requestedStylePreset || task?.subtitle_style_preset || 'bilingual_simple',
          outputMode,
          bilingualLayout
        )
    return { content, count: rows.length, format }
  }

  return {
    count: rows.length,
    content: SubtitleService.buildSrtContent(entries as any, outputMode, bilingualLayout),
    format
  }
})
