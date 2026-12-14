import { apiError } from '../utils/apiError'
import { toUtcIsoString } from '~~/shared/time'
import { useDb } from '../utils/db'
import { getMediaRoots } from '../utils/mediaRoots'
import { taskListQuerySchema } from '../utils/validation'
import { normalizeSubtitleStyle } from '~~/shared/subtitleStyles'

function isSubtitlePath(value: unknown) {
  return /\.(?:srt|ass|ssa|vtt)$/i.test(String(value || ''))
}

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const parsed = taskListQuerySchema.safeParse(query)
  if (!parsed.success) {
    throw apiError(400, '分页参数不合法')
  }
  const { page, pageSize, status, q } = parsed.data
  const db = useDb()

  const conditions: string[] = []
  const params: any[] = []
  if (status) {
    conditions.push('tasks.status = ?')
    params.push(String(status))
  }
  if (q) {
    conditions.push('file_path LIKE ?')
    params.push(`%${String(q)}%`)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const totalRow = db.prepare(`SELECT COUNT(*) as count FROM tasks ${where}`).get(...params) as { count?: number } | undefined
  const total = Number(totalRow?.count || 0)
  const offset = (page - 1) * pageSize
  const rows = db.prepare(`
    SELECT tasks.*, tb.name AS batch_name, tb.status AS batch_status,
      tj.status AS queue_status, tj.priority AS queue_priority,
      tj.sort_order AS queue_sort_order,
      tj.attempts AS queue_attempts, tj.max_attempts AS queue_max_attempts,
      (SELECT COUNT(*) FROM task_review_entries tre WHERE tre.task_id = tasks.task_id) AS review_entry_count
    FROM tasks
    LEFT JOIN task_batches tb ON tb.id = tasks.batch_id
    LEFT JOIN task_jobs tj ON tj.task_id = tasks.task_id
    ${where}
    ORDER BY tasks.created_at DESC, COALESCE(tasks.history_seq, tasks.rowid) DESC
    LIMIT ? OFFSET ?
  `).all(...params, pageSize, offset) as any[]

  const roots = await getMediaRoots()
  const rootMap = new Map(roots.map(root => [root.id, root]))
  const defaultRootName = roots[0]?.name || '默认媒体库'
  const resolveRootName = (rootId: unknown) => {
    if (!rootId) return defaultRootName
    return rootMap.get(String(rootId))?.name || '默认媒体库'
  }

  const tasks = rows.map(task => {
    const rootName = resolveRootName(task.root_id)

    const reviewEntryCount = Number(task.review_entry_count || 0)
    const terminalStatus = ['done', 'error', 'cancelled', 'review'].includes(String(task.status))
    const subtitleStyle = (() => {
      try { return task.subtitle_style_json ? normalizeSubtitleStyle(JSON.parse(task.subtitle_style_json), task.output_mode) : undefined } catch { return undefined }
    })()
    const taskView = { ...task }
    delete taskView.track_policy_json
    delete taskView.subtitle_style_json
    delete taskView.style_prompt
    delete taskView.custom_instructions
    delete taskView.content_background
    delete taskView.source_subtitle_path
    delete taskView.asr_checkpoint_key
    return {
      ...taskView,
      taskId: task.task_id,
      reviewEntryCount,
      reviewAvailable: terminalStatus && (reviewEntryCount > 0 || isSubtitlePath(task.output_path) || isSubtitlePath(task.source_subtitle_path) || isSubtitlePath(task.file_path)),
      filePath: task.file_path,
      rootId: task.root_id,
      seriesKey: task.series_key || undefined,
      batchId: task.batch_id || undefined,
      batchName: task.batch_name || undefined,
      batchStatus: task.batch_status || undefined,
      queueStatus: task.queue_status || '',
      priority: Number(task.queue_priority || 0),
      sortOrder: task.queue_sort_order == null ? undefined : Number(task.queue_sort_order),
      queueAttempts: Number(task.queue_attempts || 0),
      queueMaxAttempts: Number(task.queue_max_attempts || 0),
      rootName,
      sourceType: task.source_type,
      trackIndex: task.track_index,
      sourceLanguage: task.source_lang || '',
      targetLanguage: task.target_lang,
      outputMode: task.output_mode,
      stylePreset: task.style_preset || 'default',
      subtitleFormat: task.subtitle_format || 'srt',
      subtitleStylePreset: subtitleStyle?.presetId || task.subtitle_style_preset || 'bilingual_simple',
      subtitleStyle,
      bilingualLayout: task.bilingual_layout || 'translated_first',
      stepProgress: Number(task.step_progress || 0),
      stepMessage: task.step_message || '',
      totalChunks: task.total_chunks,
      completedChunks: task.done_chunks,
      createdAt: toUtcIsoString(task.created_at),
      updatedAt: toUtcIsoString(task.updated_at),
      startedAt: task.started_at ? toUtcIsoString(task.started_at) : undefined,
      stepStartedAt: task.step_started_at ? toUtcIsoString(task.step_started_at) : undefined,
      finishedAt: task.finished_at ? toUtcIsoString(task.finished_at) : undefined,
      pausedAt: task.paused_at ? toUtcIsoString(task.paused_at) : undefined,
      pausedTotalMs: Number(task.paused_total_ms || 0),
      queuedAt: task.queued_at ? toUtcIsoString(task.queued_at) : undefined,
      waitTotalMs: Number(task.wait_total_ms || 0),
      activeTotalMs: Number(task.active_total_ms || 0),
      retryWaitTotalMs: Number(task.retry_wait_total_ms || 0),
      attemptStartedAt: task.attempt_started_at ? toUtcIsoString(task.attempt_started_at) : undefined,
      pauseRequested: Boolean(task.pause_requested_at),
      pauseRequestedAt: task.pause_requested_at ? toUtcIsoString(task.pause_requested_at) : undefined
    }
  })

  return { tasks, totalItems: tasks.length, total, page, pageSize }
})
