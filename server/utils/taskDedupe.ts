import type { TrackPolicy, TranslationTask } from '../../types'

export const ACTIVE_TASK_STATUSES = [
  'queued',
  'probing',
  'extracting',
  'extracting_audio',
  'transcribing',
  'ocr',
  'parsing',
  'translating',
  'exporting'
] as const

export interface ActiveTaskKey {
  filePath: string
  rootId?: string | null
  sourceType?: string
  trackIndex?: number | null
  trackPolicy?: TrackPolicy | null
  model?: string
  stylePrompt?: string
  forceRetranslate?: boolean
  targetLanguage: string
  outputMode: string
  subtitleFormat: string
  subtitleStyleJson?: string
  bilingualLayout?: string
}

/** Stable JSON for persisted track policies so dedupe comparisons do not depend on key order. */
export function serializeTrackPolicy(policy?: TrackPolicy | null): string {
  if (!policy) return '{}'
  const normalized: Record<string, unknown> = {}
  for (const key of Object.keys(policy).sort()) {
    const value = (policy as Record<string, unknown>)[key]
    if (value !== undefined) normalized[key] = value
  }
  return JSON.stringify(normalized)
}

export function findActiveTaskDuplicate(db: any, key: ActiveTaskKey): string | null {
  const statuses = [...ACTIVE_TASK_STATUSES]
  const row = db.prepare(`
    SELECT task_id FROM tasks
    WHERE file_path = ?
      AND COALESCE(root_id, '') = COALESCE(?, '')
      AND source_type = ?
      AND COALESCE(track_index, -1) = COALESCE(?, -1)
      AND output_mode = ?
      AND subtitle_format = ?
      AND (? = '' OR COALESCE(subtitle_style_json, '') = ?)
      AND (? = '' OR bilingual_layout = ?)
      AND COALESCE(model, '') = COALESCE(?, '')
      AND COALESCE(style_prompt, '') = COALESCE(?, '')
      AND COALESCE(track_policy_json, '{}') = ?
      AND force_retranslate = ?
      AND status IN (${statuses.map(() => '?').join(',')})
      AND (? = 'original' OR target_lang = ?)
    ORDER BY created_at DESC
    LIMIT 1
  `).get(
    key.filePath,
    key.rootId || '',
    key.sourceType || '',
    key.trackIndex ?? null,
    key.outputMode,
    key.subtitleFormat,
    key.subtitleStyleJson || '',
    key.subtitleStyleJson || '',
    key.bilingualLayout || '',
    key.bilingualLayout || '',
    key.model || '',
    key.stylePrompt || '',
    serializeTrackPolicy(key.trackPolicy),
    key.forceRetranslate ? 1 : 0,
    ...statuses,
    key.outputMode,
    key.targetLanguage
  ) as { task_id?: string } | undefined
  return row?.task_id ? String(row.task_id) : null
}

export function isActiveTaskStatus(task: TranslationTask | null | undefined): boolean {
  return ACTIVE_TASK_STATUSES.includes(String(task?.status || '') as any)
}
