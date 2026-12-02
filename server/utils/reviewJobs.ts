import { v4 as uuidv4 } from 'uuid'
import { useDb } from './db'
import { logger } from './logger'
import { runReviewRetranslate } from './reviewRetranslate'
import { runReviewAb } from './reviewAb'
import { CostService } from './cost'

export interface ReviewJob {
  id: string
  taskId: string
  status: 'queued' | 'running' | 'done' | 'partial' | 'error'
  kind: string
  total: number
  completed: number
  error: string | null
  result: any | null
  createdAt: string
  updatedAt: string
  startedAt: string | null
  finishedAt: string | null
}

const MAX_CONCURRENT_JOBS = 1
const HEARTBEAT_INTERVAL_MS = 15_000
const STALE_SECONDS = Math.max(60, Number(process.env.SUBX_REVIEW_JOB_STALE_SECONDS || 120))
const RECOVERY_INTERVAL_MS = 60_000

let activeJobs = 0
let pumping = false
let createLocked = false
let recoveryTimer: ReturnType<typeof setInterval> | null = null
const runningJobIds = new Set<string>()

function mapJob(row: any): ReviewJob {
  let result: any = null
  if (row?.result_json) {
    try { result = JSON.parse(String(row.result_json)) } catch { result = null }
  }
  return {
    id: String(row.id),
    taskId: String(row.task_id),
    status: String(row.status || 'queued') as ReviewJob['status'],
    kind: String(row.kind || 'retranslate'),
    total: Number(row.total || 0),
    completed: Number(row.completed || 0),
    error: row.error ? String(row.error) : null,
    result,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    startedAt: row.started_at ? String(row.started_at) : null,
    finishedAt: row.finished_at ? String(row.finished_at) : null
  }
}

function beginTransaction(db: any) {
  db.exec('BEGIN IMMEDIATE')
}

function uniqueIds(ids: string[]): string[] {
  return Array.from(new Set(ids.map(String).filter(Boolean)))
}

function parseIds(json: unknown): string[] {
  try {
    const parsed = JSON.parse(String(json || '[]'))
    return Array.isArray(parsed) ? uniqueIds(parsed.map(String)) : []
  } catch {
    return []
  }
}

function normalizeOptions(value: unknown): any {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, any> = {}
  for (const key of Object.keys(value as Record<string, any>).sort()) {
    result[key] = (value as Record<string, any>)[key]
  }
  return result
}

function optionsKey(value: unknown): string {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return JSON.stringify(normalizeOptions(value))
  }
  try { return JSON.stringify(normalizeOptions(JSON.parse(String(value || '{}')))) } catch { return '{}' }
}

function withCreateLock<T>(fn: () => T): T {
  if (createLocked) {
    throw new Error('review job create is already running')
  }
  createLocked = true
  try {
    return fn()
  } finally {
    createLocked = false
  }
}

function claimJob(): any | null {
  const db = useDb()
  beginTransaction(db)
  try {
    const queuedSql = `
      SELECT id
      FROM review_jobs
      WHERE status = 'queued'
      ORDER BY created_at ASC, id ASC
      LIMIT 1
    `
    const candidate = db.prepare(queuedSql).get() as any
    if (!candidate?.id) {
      db.exec('COMMIT')
      return null
    }
    const info = db.prepare(`
      UPDATE review_jobs
      SET status = 'running', started_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ? AND status = 'queued'
    `).run(candidate.id)
    if (!info.changes) {
      db.exec('COMMIT')
      return null
    }
    const claimed = db.prepare(`
      SELECT id, task_id, subtitle_ids_json, kind, options_json, total, completed
      FROM review_jobs
      WHERE id = ?
    `).get(candidate.id) as any
    db.exec('COMMIT')
    return claimed || null
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
    throw error
  }
}

async function runJob(job: any) {
  const db = useDb()
  const jobId = String(job.id)
  runningJobIds.add(jobId)
  const subtitleIds = parseIds(job.subtitle_ids_json)
  const totalEntries = subtitleIds.length
  const heartbeat = setInterval(() => {
    try {
      db.prepare(`
        UPDATE review_jobs
        SET updated_at = datetime('now')
        WHERE id = ? AND status = 'running'
      `).run(jobId)
    } catch { /* heartbeat is best effort */ }
  }, HEARTBEAT_INTERVAL_MS)
  heartbeat.unref?.()
  try {
    let options: any = {}
    try { options = JSON.parse(String(job.options_json || '{}')) } catch { options = {} }
    const onProgress = (completed: number) => {
      try {
        db.prepare(`
          UPDATE review_jobs
          SET completed = ?, updated_at = datetime('now')
          WHERE id = ? AND status = 'running'
        `).run(Math.max(0, Math.min(Number(completed) || 0, totalEntries)), jobId)
      } catch { /* progress is best effort */ }
    }
    const result = job.kind === 'ab'
      ? await runReviewAb({
          taskId: String(job.task_id),
          subtitleIds,
          source: options.source,
          model: options.model,
          label: options.label,
          onProgress
        })
      : await runReviewRetranslate({
          taskId: String(job.task_id),
          subtitleIds,
          onProgress
        })
    const resultEntries = Array.isArray((result as any)?.entries) ? (result as any).entries as any[] : []
    const failed = Array.isArray((result as any)?.failed)
      ? (result as any).failed.map(String).filter(Boolean)
      : resultEntries.filter((entry: any) => entry?.failed).map((entry: any) => String(entry.subtitleId)).filter(Boolean)
    const partial = (result as any)?.partial === true || failed.length > 0
    const updatedCount = (result as any)?.updated != null
      ? Math.max(0, Math.min(Number((result as any).updated || 0), totalEntries))
      : resultEntries.filter((entry: any) => !entry?.failed).length
    const failedCount = failed.length
    const status: ReviewJob['status'] = failedCount === 0
      ? 'done'
      : (updatedCount > 0 ? 'partial' : 'error')
    const error = failedCount > 0
      ? (status === 'error'
          ? `重译失败：${failedCount}/${totalEntries} 条字幕未成功翻译，已保留旧译文`
          : `部分失败：${failedCount}/${totalEntries} 条字幕未成功翻译，已保留旧译文`)
      : null
    const versionId = job.kind === 'ab' ? Number((result as any)?.version?.id || 0) || null : null
    const latest = db.prepare('SELECT status FROM review_jobs WHERE id = ?').get(jobId) as { status?: string } | undefined
    if (String(latest?.status || '') !== 'running') return
    db.prepare(`
      UPDATE review_jobs
      SET status = ?, completed = ?, error = ?, result_json = ?, version_id = ?, finished_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ? AND status = 'running'
    `).run(status, updatedCount, error, JSON.stringify(result), versionId, jobId)
  } catch (error: any) {
    const message = String(error?.message || error || '核对重译失败')
    try {
      const latest = db.prepare('SELECT status FROM review_jobs WHERE id = ?').get(jobId) as { status?: string } | undefined
      if (String(latest?.status || '') !== 'running') return
      db.prepare(`
        UPDATE review_jobs
        SET status = 'error', error = ?, finished_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ? AND status = 'running'
      `).run(message, jobId)
    } catch { /* best effort */ }
    logger.error({ err: { message }, jobId, taskId: job.task_id }, 'review retranslate job failed')
  } finally {
    clearInterval(heartbeat)
    runningJobIds.delete(jobId)
    try {
      await CostService.recordTaskCost(String(job.task_id))
    } catch { /* cost recording is best effort */ }
    activeJobs = Math.max(0, activeJobs - 1)
    void ReviewJobService.kick()
  }
}

export const ReviewJobService = {
  async kick() {
    ensureRecoveryTimer()
    if (pumping) return
    pumping = true
    try {
      while (activeJobs < MAX_CONCURRENT_JOBS) {
        const job = claimJob()
        if (!job) break
        activeJobs += 1
        void runJob(job)
      }
    } catch (error) {
      logger.error({ err: error }, 'failed to pump review jobs')
    } finally {
      pumping = false
    }
  },

  create(taskId: string, subtitleIds: string[], options: { kind?: 'retranslate' | 'ab', options?: Record<string, any> } = {}) {
    const db = useDb()
    const kind = options.kind === 'ab' ? 'ab' : 'retranslate'
    const requestedIds = uniqueIds(subtitleIds.map(String))
    const requestedOptions = normalizeOptions(options.options || {})
    const requestedOptionsKey = optionsKey(requestedOptions)
    let jobId = ''

    withCreateLock(() => {
      beginTransaction(db)
      try {
        const active = db.prepare(`
          SELECT id, status, subtitle_ids_json, options_json, created_at
          FROM review_jobs
          WHERE task_id = ? AND kind = ? AND status IN ('queued', 'running')
          ORDER BY created_at ASC, id ASC
        `).all(taskId, kind) as any[]

        const running = active.filter(row => String(row.status) === 'running')
        const queued = active.filter(row => String(row.status) === 'queued')
        const runningCovered = new Set<string>()
        for (const row of running) {
          for (const id of parseIds(row.subtitle_ids_json)) runningCovered.add(id)
        }
        const remainingIds = requestedIds.filter(id => !runningCovered.has(id))
        const matchingQueued = queued.filter(row => optionsKey(row.options_json) === requestedOptionsKey)
        const target = matchingQueued.length ? matchingQueued[matchingQueued.length - 1] : null

        if (target) {
          const existingIds = parseIds(target.subtitle_ids_json).filter(id => !runningCovered.has(id))
          const mergedIds = uniqueIds([...existingIds, ...remainingIds])
          if (mergedIds.length === parseIds(target.subtitle_ids_json).length) {
            jobId = String(target.id)
          } else if (!mergedIds.length && running.length) {
            jobId = String(running[running.length - 1].id)
          } else {
            const info = db.prepare(`
              UPDATE review_jobs
              SET subtitle_ids_json = ?, total = ?, updated_at = datetime('now')
              WHERE id = ? AND status = 'queued'
            `).run(JSON.stringify(mergedIds), mergedIds.length, target.id)
            if (info.changes > 0) {
              jobId = String(target.id)
            } else {
              jobId = uuidv4()
              db.prepare(`
                INSERT INTO review_jobs (id, task_id, subtitle_ids_json, status, kind, options_json, total, completed, created_at, updated_at)
                VALUES (?, ?, ?, 'queued', ?, ?, ?, 0, datetime('now'), datetime('now'))
              `).run(jobId, taskId, JSON.stringify(mergedIds), kind, JSON.stringify(requestedOptions), mergedIds.length)
            }
          }
        } else if (!remainingIds.length && running.length) {
          jobId = String(running[running.length - 1].id)
        } else {
          const nextIds = remainingIds.length ? remainingIds : requestedIds
          jobId = uuidv4()
          db.prepare(`
            INSERT INTO review_jobs (id, task_id, subtitle_ids_json, status, kind, options_json, total, completed, created_at, updated_at)
            VALUES (?, ?, ?, 'queued', ?, ?, ?, 0, datetime('now'), datetime('now'))
          `).run(jobId, taskId, JSON.stringify(nextIds), kind, JSON.stringify(requestedOptions), nextIds.length)
        }

        db.exec('COMMIT')
      } catch (error) {
        try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
        throw error
      }
    })

    const job = this.get(jobId)
    void this.kick()
    return job
  },

  get(jobId: string): ReviewJob | null {
    const row = useDb().prepare(`
      SELECT id, task_id, status, kind, total, completed, error, result_json, created_at, updated_at, started_at, finished_at
      FROM review_jobs
      WHERE id = ?
    `).get(jobId)
    return row ? mapJob(row) : null
  },

  latestForTask(taskId: string, kind: string | null = 'retranslate'): ReviewJob | null {
    const params: any[] = [taskId]
    let sql = `
      SELECT id, task_id, status, kind, total, completed, error, result_json, created_at, updated_at, started_at, finished_at
      FROM review_jobs
      WHERE task_id = ?
    `
    if (kind) {
      sql += ' AND kind = ?'
      params.push(kind)
    }
    sql += ' ORDER BY created_at DESC, id DESC LIMIT 1'
    const row = useDb().prepare(sql).get(...params)
    return row ? mapJob(row) : null
  },

  listForTask(taskId: string, kind: string | null = null, limit = 50): ReviewJob[] {
    const params: any[] = [taskId]
    let sql = `
      SELECT id, task_id, status, kind, total, completed, error, result_json, created_at, updated_at, started_at, finished_at
      FROM review_jobs
      WHERE task_id = ?
    `
    if (kind) {
      sql += ' AND kind = ?'
      params.push(kind)
    }
    sql += ' ORDER BY created_at DESC, id DESC LIMIT ?'
    params.push(Math.max(1, Math.min(Number(limit) || 50, 200)))
    const rows = useDb().prepare(sql).all(...params) as any[]
    return rows.map(mapJob)
  },

  activeForTask(taskId: string): ReviewJob[] {
    return this.listForTask(taskId, null, 200)
      .filter(job => job.status === 'queued' || job.status === 'running')
  },

  recoverInterrupted(options: { kick?: boolean } = {}) {
    try {
      const db = useDb()
      const stale = db.prepare(`
        SELECT id
        FROM review_jobs
        WHERE status = 'running'
          AND (updated_at IS NULL OR updated_at < datetime('now', ?))
      `).all(`-${STALE_SECONDS} seconds`) as Array<{ id?: string }>
      const requeue = db.prepare(`
        UPDATE review_jobs
        SET status = 'queued', started_at = NULL, updated_at = datetime('now')
        WHERE id = ? AND status = 'running'
      `)
      for (const row of stale) {
        const id = String(row?.id || '')
        if (!id || runningJobIds.has(id)) continue
        try { requeue.run(id) } catch { /* ignore per-job recovery failure */ }
      }
    } catch { /* ignore recovery failures */ }
    if (options.kick !== false) {
      const timer = setTimeout(() => { void this.kick() }, 0)
      timer.unref?.()
    }
  }
}

function ensureRecoveryTimer() {
  if (recoveryTimer) return
  recoveryTimer = setInterval(() => {
    try { ReviewJobService.recoverInterrupted() } catch { /* best effort */ }
  }, RECOVERY_INTERVAL_MS)
  recoveryTimer.unref?.()
}
