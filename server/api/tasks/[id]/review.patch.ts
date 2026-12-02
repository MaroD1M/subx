import { apiError } from '../../../utils/apiError'
import { useDb } from '../../../utils/db'
import { parseBody, reviewPatchSchema } from '../../../utils/validation'
import { ReviewVersionService } from '../../../utils/reviewVersions'

interface PreparedReviewEntry {
  subtitleId: string
  translatedText: string | null
  finalText: string | null
  reviewStatus: string | null
  startTime: string | null
  endTime: string | null
  sortOrder: number | null
  selected: number | null
  edited: number | null
}

function parseReviewTime(value: unknown): number | null {
  const match = String(value || '').trim().match(/^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})$/)
  if (!match) return null
  const minutes = Number(match[2])
  const seconds = Number(match[3])
  if (minutes > 59 || seconds > 59) return null
  const milliseconds = Number(String(match[4]).padEnd(3, '0').slice(0, 3))
  return Number(match[1]) * 3600 + minutes * 60 + seconds + milliseconds / 1000
}

function prepareEntry(entry: any): PreparedReviewEntry {
  const translatedText = entry.translatedText === undefined ? null : String(entry.translatedText)
  const finalText = entry.finalText === undefined ? null : String(entry.finalText)
  const reviewStatus = entry.reviewStatus === undefined ? null : String(entry.reviewStatus)
  const startTime = entry.startTime === undefined ? null : String(entry.startTime)
  const endTime = entry.endTime === undefined ? null : String(entry.endTime)
  if (startTime !== null && parseReviewTime(startTime) == null) {
    throw apiError(400, '字幕开始时间不合法')
  }
  if (endTime !== null && parseReviewTime(endTime) == null) {
    throw apiError(400, '字幕结束时间不合法')
  }
  if (startTime !== null && endTime !== null && parseReviewTime(endTime)! <= parseReviewTime(startTime)!) {
    throw apiError(400, '字幕开始/结束时间不合法')
  }
  return {
    subtitleId: String(entry.subtitleId),
    translatedText,
    finalText,
    reviewStatus,
    startTime,
    endTime,
    sortOrder: Number.isFinite(Number(entry.sortOrder)) ? Number(entry.sortOrder) : null,
    selected: entry.selected === undefined ? null : (entry.selected ? 1 : 0),
    edited: entry.edited === undefined ? null : (entry.edited ? 1 : 0)
  }
}

function beginTransaction(db: any) {
  db.exec('BEGIN IMMEDIATE')
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw apiError(400, 'Task ID is required')
  }

  const body = await parseBody(event, reviewPatchSchema)
  const db = useDb()
  const entries = Array.isArray(body?.entries) ? body.entries : []
  const nextBilingualLayout = body?.bilingualLayout ? String(body.bilingualLayout) : ''
  const layout = nextBilingualLayout === 'translated_first' || nextBilingualLayout === 'original_first'
    ? nextBilingualLayout
    : ''

  const activeJob = db.prepare(`
    SELECT id FROM review_jobs
    WHERE task_id = ? AND status IN ('queued', 'running')
    LIMIT 1
  `).get(id) as { id?: string } | undefined
  if (activeJob?.id) {
    throw apiError(409, '重译任务进行中，请等待完成后再保存修改')
  }

  const prepared = entries.map(prepareEntry)

  if (prepared.length) {
    const existingRows = db.prepare(`
      SELECT subtitle_id, start_time, end_time FROM task_review_entries WHERE task_id = ?
    `).all(id) as Array<{ subtitle_id?: string, start_time?: string | null, end_time?: string | null }>
    const existingById = new Map(existingRows.map(row => [String(row.subtitle_id), row]))
    for (const entry of prepared) {
      const existing = existingById.get(entry.subtitleId)
      const effectiveStart = entry.startTime ?? existing?.start_time ?? null
      const effectiveEnd = entry.endTime ?? existing?.end_time ?? null
      const start = effectiveStart == null ? null : parseReviewTime(effectiveStart)
      const end = effectiveEnd == null ? null : parseReviewTime(effectiveEnd)
      if (start != null && end != null && end <= start) {
        throw apiError(400, '字幕开始/结束时间不合法')
      }
    }
  }

  const stmt = db.prepare(`
    UPDATE task_review_entries
    SET translated_text = COALESCE(?, translated_text),
      final_text = COALESCE(?, final_text),
      review_status = COALESCE(?, review_status),
      start_time = COALESCE(?, start_time), end_time = COALESCE(?, end_time),
      sort_order = COALESCE(?, sort_order), selected = COALESCE(?, selected), edited = COALESCE(?, edited),
      quality_score = CASE WHEN ? THEN NULL ELSE quality_score END,
      quality_issues = CASE WHEN ? THEN '[]' ELSE quality_issues END,
      updated_at = datetime('now')
    WHERE task_id = ? AND subtitle_id = ?
  `)

  let updated = 0
  beginTransaction(db)
  try {
    if (layout) {
      db.prepare(`
        UPDATE tasks
        SET bilingual_layout = ?, updated_at = datetime('now')
        WHERE task_id = ?
      `).run(layout, id)
    }

    for (const entry of prepared) {
      const editedFlag = entry.edited === 1 ? 1 : 0
      const info = stmt.run(
        entry.translatedText,
        entry.finalText,
        entry.reviewStatus,
        entry.startTime,
        entry.endTime,
        entry.sortOrder,
        entry.selected,
        entry.edited,
        editedFlag,
        editedFlag,
        id,
        entry.subtitleId
      )
      updated += Number(info.changes || 0)
    }
    db.exec('COMMIT')
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
    throw error
  }

  if (!prepared.length) {
    return { success: true, updated: 0 }
  }

  try {
    const auth = event.context.auth as { name?: string } | undefined
    ReviewVersionService.snapshot(id, {
      kind: 'save',
      label: '手动保存',
      source: 'user',
      createdBy: auth?.name || '',
      skipIfSame: true
    })
  } catch { /* version snapshots must not block saving */ }

  return { success: true, updated }
})
