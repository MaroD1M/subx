import type { TranslationTask } from '../../types'
import { ConfigService } from './config'
import { useDb } from './db'
import { logger } from './logger'
import { normalizeTaskRetryPolicy, retryDelaySeconds, type TaskRetryPolicy } from './taskRetry'
import { QueueControlService } from './queueControl'
import { parseTimestamp, toDbUtcTimestamp } from '~~/shared/time'
import {
  cancelledTaskIds,
  isTaskCancelled,
  isTerminalStatus,
  taskAbortControllers
} from './taskState'

export interface TaskQueueRunner {
  getTask(taskId: string): TranslationTask | null
  process(taskId: string, openaiConfig?: { apiKey: string, baseUrl?: string }): Promise<void>
}

export interface TaskQueueAddOptions {
  priority?: number
  scheduledAt?: string | null
  batchId?: string | null
  retryPolicy?: Partial<TaskRetryPolicy> | null
}

export interface TaskQueueAddManyEntry {
  taskId: string
  openaiConfig?: { apiKey: string, baseUrl?: string }
  options?: TaskQueueAddOptions
}

export interface QueueJobRecord {
  task_id: string
  priority: number
  next_run_at?: string | null
  sort_order?: number
  wait_started_at?: string | null
  created_at?: string | null
  updated_at?: string | null
  attempts?: number
  max_attempts?: number
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error: any) {
    return error?.code === 'EPERM'
  }
}

function isRunningOwnerAlive(lockedBy: string | null | undefined, workerId: string, startup: boolean): boolean {
  if (!lockedBy) return true
  if (startup && lockedBy === workerId) return false
  const pid = Number(lockedBy)
  if (Number.isInteger(pid) && pid > 0) return isProcessAlive(pid)
  return true
}

export const QUEUE_ORDER_SQL = 'priority DESC, sort_order ASC, next_run_at ASC, created_at ASC, task_id ASC'

export function queueOrderSql(alias?: string): string {
  const prefix = alias ? `${alias}.` : ''
  return `${prefix}priority DESC, ${prefix}sort_order ASC, ${prefix}next_run_at ASC, ${prefix}created_at ASC, ${prefix}task_id ASC`
}

function settleQueuedWait(db: any, taskId: string, attempts: number | undefined, waitStartedAt: string | null | undefined, now = Date.now()): number {
  const start = parseTimestamp(waitStartedAt)
  if (!start) return 0
  const waitMs = Math.max(0, now - start.getTime())
  const retryWaitMs = Number(attempts || 0) > 0 ? waitMs : 0
  try {
    db.prepare(`
      UPDATE tasks
      SET wait_total_ms = COALESCE(wait_total_ms, 0) + ?,
          retry_wait_total_ms = COALESCE(retry_wait_total_ms, 0) + ?
      WHERE task_id = ?
    `).run(waitMs, retryWaitMs, taskId)
  } catch { /* timing bookkeeping is best effort */ }
  return waitMs
}

export class QueueReorderError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message)
    this.name = 'QueueReorderError'
  }
}

export function loadWaitingJobs(): QueueJobRecord[] {
  return useDb().prepare(`
    SELECT task_id, priority, next_run_at, sort_order, wait_started_at, created_at, updated_at, attempts, max_attempts
    FROM task_jobs
    WHERE status = 'queued'
      AND next_run_at <= datetime('now')
      AND attempts < max_attempts
    ORDER BY ${queueOrderSql()}
  `).all() as QueueJobRecord[]
}

export function reorderWaitingTask(taskId: string, targetTaskId: string, position: 'before' | 'after'): void {
  if (taskId === targetTaskId) return
  const db = useDb()
  const initial = loadWaitingJobs()
  const initialMoving = initial.find(job => job.task_id === taskId)
  const initialTarget = initial.find(job => job.task_id === targetTaskId)
  if (!initialMoving) {
    throw new QueueReorderError(400, '仅可调整可立即执行的等待任务顺序')
  }
  if (!initialTarget) {
    const targetExists = db.prepare('SELECT 1 AS found FROM task_jobs WHERE task_id = ?').get(targetTaskId)
    throw new QueueReorderError(targetExists ? 409 : 400, targetExists ? '目标任务已开始执行或状态已变更' : '仅可调整可立即执行的等待任务顺序')
  }

  db.exec('BEGIN')
  try {
    const jobs = loadWaitingJobs()
    const moving = jobs.find(job => job.task_id === taskId)
    const target = jobs.find(job => job.task_id === targetTaskId)
    if (!moving || !target) {
      throw new QueueReorderError(409, '任务状态已变更，请刷新后重试')
    }

    const targetPriority = Number(target.priority || 0)
    const group = jobs.filter(job => job.task_id !== moving.task_id && Number(job.priority || 0) === targetPriority)
    const targetIndex = group.findIndex(job => job.task_id === target.task_id)
    if (targetIndex < 0) {
      throw new QueueReorderError(409, '目标任务已不在等待队列中')
    }

    const insertIndex = position === 'after' ? targetIndex + 1 : targetIndex
    const previous = group[insertIndex - 1]
    const next = group[insertIndex]
    let nextSortOrder: number | null = null
    if (!previous && next) {
      nextSortOrder = Number(next.sort_order || 0) - 1
    } else if (previous && !next) {
      nextSortOrder = Number(previous.sort_order || 0) + 1
    } else if (previous && next) {
      const low = Number(previous.sort_order || 0)
      const high = Number(next.sort_order || 0)
      if (high - low > 1e-6) nextSortOrder = (low + high) / 2
    }

    const moveInfo = db.prepare(`
      UPDATE task_jobs
      SET priority = ?, sort_order = ?, updated_at = datetime('now')
      WHERE task_id = ?
        AND status = 'queued'
        AND next_run_at <= datetime('now')
        AND attempts < max_attempts
    `).run(targetPriority, nextSortOrder ?? Number(moving.sort_order || 0), moving.task_id)
    if (Number(moveInfo.changes || 0) === 0) {
      throw new QueueReorderError(409, '任务状态已变更，请刷新后重试')
    }

    if (nextSortOrder == null) {
      const reordered = group.slice()
      reordered.splice(insertIndex, 0, { ...moving, priority: targetPriority })
      const update = db.prepare(`
        UPDATE task_jobs SET sort_order = ?, updated_at = datetime('now')
        WHERE task_id = ? AND status IN ('queued', 'paused')
      `)
      reordered.forEach((job, index) => {
        const info = update.run(index + 1, job.task_id)
        if (job.task_id === moving.task_id && Number(info.changes || 0) === 0) {
          throw new QueueReorderError(409, '任务状态已变更，请刷新后重试')
        }
      })
    }

    db.exec('COMMIT')
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
    throw error
  }
}

export class TaskQueue {
  private active = 0
  private pumping = false
  private workerId = process.env.SUBX_WORKER_ID || `${process.pid}`
  private runtimeConfigs = new Map<string, { apiKey: string, baseUrl?: string }>()
  private heartbeats = new Map<string, ReturnType<typeof setInterval>>()
  private wakeTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private runner: TaskQueueRunner) {}

  async add(taskId: string, openaiConfig?: { apiKey: string, baseUrl?: string }, options: TaskQueueAddOptions = {}): Promise<void> {
    this.enqueue(taskId, openaiConfig, options)
    void this.kick()
  }

  async addMany(entries: TaskQueueAddManyEntry[]): Promise<void> {
    const list = entries.filter(entry => entry?.taskId)
    if (!list.length) return
    const db = useDb()
    db.exec('BEGIN')
    try {
      for (const entry of list) {
        this.enqueue(entry.taskId, entry.openaiConfig, entry.options || {})
      }
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
      throw error
    }
    void this.kick()
  }

  enqueueOnly(taskId: string, openaiConfig?: { apiKey: string, baseUrl?: string }, options: TaskQueueAddOptions = {}): boolean {
    return this.enqueue(taskId, openaiConfig, options)
  }

  private enqueue(taskId: string, openaiConfig?: { apiKey: string, baseUrl?: string }, options: TaskQueueAddOptions = {}): boolean {
    const db = useDb()
    const existing = db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(taskId) as { status?: string } | undefined
    if (existing?.status === 'running') {
      // A running job already owns its attempts/locks/heartbeat and possibly a
      // cancellation marker. Re-adding it must not turn it back into a fresh job.
      return false
    }
    if (existing?.status === 'cancelled') {
      // Cancellation is terminal for this job; do not silently resurrect it.
      return false
    }
    cancelledTaskIds.delete(taskId)
    if (openaiConfig) this.runtimeConfigs.set(taskId, openaiConfig)
    const retryPolicy = normalizeTaskRetryPolicy(options.retryPolicy)
    const scheduledAt = toDbUtcTimestamp(options.scheduledAt)
    const nextRunAt = scheduledAt || toDbUtcTimestamp(new Date()) || ''
    const priority = Math.max(-1000, Math.min(1000, Math.floor(Number(options.priority) || 0)))
    const maxRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM task_jobs WHERE priority = ?').get(priority) as { max_order?: number } | undefined
    const sortOrder = Number(maxRow?.max_order || 0) + 1
    db.prepare("UPDATE tasks SET queued_at = COALESCE(queued_at, datetime('now')) WHERE task_id = ?").run(taskId)
    db.prepare(`
      INSERT INTO task_jobs (task_id, status, attempts, max_attempts, next_run_at, locked_by, locked_at, heartbeat_at, claimed_at, last_error, batch_id, priority, sort_order, scheduled_at, wait_started_at, retry_policy_json, created_at, updated_at)
      VALUES (?, 'queued', 0, ?, ?, NULL, NULL, NULL, NULL, NULL, ?, ?, ?, ?, datetime('now'), ?, datetime('now'), datetime('now'))
      ON CONFLICT(task_id) DO UPDATE SET
        status='queued',
        attempts=CASE WHEN task_jobs.status = 'queued' THEN task_jobs.attempts ELSE 0 END,
        max_attempts=excluded.max_attempts,
        next_run_at=excluded.next_run_at,
        locked_by=NULL,
        locked_at=NULL,
        heartbeat_at=NULL,
        claimed_at=NULL,
        last_error=NULL,
        batch_id=excluded.batch_id,
        priority=excluded.priority,
        sort_order=CASE WHEN task_jobs.status = 'queued' THEN task_jobs.sort_order ELSE excluded.sort_order END,
        scheduled_at=excluded.scheduled_at,
        wait_started_at=excluded.wait_started_at,
        retry_policy_json=excluded.retry_policy_json,
        updated_at=datetime('now')
    `).run(
      taskId,
      retryPolicy.maxAttempts,
      nextRunAt,
      options.batchId || null,
      priority,
      sortOrder,
      scheduledAt,
      JSON.stringify(retryPolicy)
    )
    return true
  }

  isActive(taskId: string) {
    if (taskAbortControllers.has(taskId)) return true
    try {
      const row = useDb().prepare("SELECT status FROM task_jobs WHERE task_id = ?").get(taskId) as { status?: string } | undefined
      return row?.status === 'running'
    } catch {
      return false
    }
  }

  isQueued(taskId: string) {
    try {
      const row = useDb().prepare("SELECT status FROM task_jobs WHERE task_id = ?").get(taskId) as { status?: string } | undefined
      return row?.status === 'queued'
    } catch {
      return false
    }
  }

  pause(taskId: string): { paused: boolean, pending: boolean } {
    try {
      const db = useDb()
      const row = db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(taskId) as { status?: string } | undefined
      const status = String(row?.status || '')
      if (status === 'paused') {
        this.runtimeConfigs.delete(taskId)
        return { paused: true, pending: false }
      }
      if (status === 'queued') {
        const detail = db.prepare('SELECT attempts, wait_started_at FROM task_jobs WHERE task_id = ?').get(taskId) as { attempts?: number, wait_started_at?: string | null } | undefined
        settleQueuedWait(db, taskId, detail?.attempts, detail?.wait_started_at)
        db.prepare("UPDATE task_jobs SET status='paused', wait_started_at=NULL, updated_at=datetime('now') WHERE task_id = ? AND status='queued'").run(taskId)
        this.runtimeConfigs.delete(taskId)
        return { paused: true, pending: false }
      }
      if (status === 'running') {
        this.runtimeConfigs.delete(taskId)
        return { paused: false, pending: true }
      }
      return { paused: false, pending: false }
    } catch {
      return { paused: false, pending: false }
    }
  }

  cancel(taskId: string) {
    cancelledTaskIds.add(taskId)
    taskAbortControllers.get(taskId)?.abort()
    this.runtimeConfigs.delete(taskId)

    let removed = false
    try {
      const db = useDb()
      const row = db.prepare('SELECT status, attempts, wait_started_at FROM task_jobs WHERE task_id = ?').get(taskId) as { status?: string, attempts?: number, wait_started_at?: string | null } | undefined
      const status = String(row?.status || '')
      if (status === 'queued' || status === 'paused') {
        settleQueuedWait(db, taskId, row?.attempts, row?.wait_started_at)
      }
      const info = db.prepare(`
        UPDATE task_jobs
        SET status='cancelled', wait_started_at=NULL, updated_at=datetime('now')
        WHERE task_id = ? AND status IN ('queued', 'running', 'paused')
      `).run(taskId)
      removed = info.changes > 0
    } catch { /* ignore job table failures */ }
    // Keep the marker until the queued claim path observes it. Deleting it here
    // would let a concurrent claim start a task that the user just cancelled.
    return removed
  }

  async recoverInterrupted(options: { startup?: boolean } = {}) {
    const db = useDb()
    const staleSeconds = Math.max(60, Number(process.env.SUBX_WORKER_STALE_SECONDS || 120))
    const staleCutoff = Date.now() - staleSeconds * 1000
    const processingStatuses = ['probing', 'extracting', 'extracting_audio', 'transcribing', 'ocr', 'parsing', 'translating', 'exporting']
    const activeStatuses = ['queued', 'retrying', ...processingStatuses]
    let paused = 0
    let recovered = 0
    let failed = 0

    const settleAttempt = (row: { task_id: string, attempt_started_at?: string | null }) => {
      if (!row.attempt_started_at) return
      const started = parseTimestamp(row.attempt_started_at)
      const elapsed = started ? Math.max(0, Date.now() - started.getTime()) : 0
      try {
        db.prepare(`
          UPDATE tasks
          SET active_total_ms = COALESCE(active_total_ms, 0) + ?, attempt_started_at = NULL
          WHERE task_id = ?
        `).run(elapsed, row.task_id)
      } catch { /* timing bookkeeping is best effort */ }
    }

    const runningRows = db.prepare(`
      SELECT tj.task_id, tj.attempts, tj.max_attempts, tj.heartbeat_at, tj.locked_by,
             t.status AS task_status, t.pause_requested_at, t.attempt_started_at
      FROM task_jobs tj
      JOIN tasks t ON t.task_id = tj.task_id
      WHERE tj.status = 'running'
    `).all() as Array<{
      task_id: string
      attempts?: number
      max_attempts?: number
      heartbeat_at?: string | null
      locked_by?: string | null
      task_status?: string | null
      pause_requested_at?: string | null
      attempt_started_at?: string | null
    }>

    for (const row of runningRows) {
      const terminalTaskStatus = String(row.task_status || '')
      if (['done', 'review', 'error', 'cancelled'].includes(terminalTaskStatus)) {
        settleAttempt(row)
        const jobStatus = terminalTaskStatus === 'cancelled'
          ? 'cancelled'
          : terminalTaskStatus === 'error'
            ? 'error'
            : 'done'
        db.prepare(`
          UPDATE task_jobs
          SET status=?, locked_by=NULL, locked_at=NULL, heartbeat_at=NULL,
              wait_started_at=NULL, updated_at=datetime('now')
          WHERE task_id = ? AND status='running'
        `).run(jobStatus, row.task_id)
        continue
      }

      const pauseRequested = row.pause_requested_at != null || row.task_status === 'paused'
      if (pauseRequested) {
        settleAttempt(row)
        db.prepare(`
          UPDATE task_jobs
          SET status='paused', locked_by=NULL, locked_at=NULL, heartbeat_at=NULL,
              wait_started_at=NULL, updated_at=datetime('now')
          WHERE task_id = ? AND status='running'
        `).run(row.task_id)
        db.prepare(`
          UPDATE tasks
          SET status='paused', paused_at=COALESCE(paused_at, datetime('now')),
              pause_requested_at=NULL, attempt_started_at=NULL, updated_at=datetime('now')
          WHERE task_id = ? AND status IN (${[...processingStatuses, 'paused'].map(() => '?').join(',')})
        `).run(row.task_id, ...processingStatuses, 'paused')
        paused += 1
        continue
      }

      const ownerAlive = isRunningOwnerAlive(row.locked_by, this.workerId, options.startup === true)
      if (ownerAlive) {
        const heartbeat = parseTimestamp(row.heartbeat_at)
        if (heartbeat && heartbeat.getTime() >= staleCutoff) continue
      }

      settleAttempt(row)
      const attempts = Number(row.attempts || 0)
      const maxAttempts = Math.max(1, Number(row.max_attempts || 3))
      if (attempts >= maxAttempts) {
        const message = '任务执行中断且重试次数已耗尽，请重新创建任务'
        db.prepare(`
          UPDATE task_jobs
          SET status='error', last_error=COALESCE(last_error, ?), locked_by=NULL, locked_at=NULL,
              heartbeat_at=NULL, wait_started_at=NULL, updated_at=datetime('now')
          WHERE task_id = ? AND status='running'
        `).run(message, row.task_id)
        db.prepare(`
          UPDATE tasks SET status='error', error=COALESCE(error, ?), updated_at=datetime('now')
          WHERE task_id = ? AND status IN (${activeStatuses.map(() => '?').join(',')})
        `).run(message, row.task_id, ...activeStatuses)
        failed += 1
      } else {
        db.prepare(`
          UPDATE task_jobs
          SET status='queued', locked_by=NULL, locked_at=NULL, heartbeat_at=NULL,
              next_run_at=datetime('now'), wait_started_at=datetime('now'), updated_at=datetime('now')
          WHERE task_id = ? AND status='running'
        `).run(row.task_id)
        recovered += 1
      }
    }

    const created = db.prepare(`
      INSERT INTO task_jobs (task_id, status, attempts, max_attempts, next_run_at, wait_started_at, locked_by, locked_at, heartbeat_at, last_error, created_at, updated_at)
      SELECT task_id, 'queued', 0, 3, datetime('now'), datetime('now'), NULL, NULL, NULL, NULL, datetime('now'), datetime('now')
      FROM tasks
      WHERE status IN (${activeStatuses.map(() => '?').join(',')})
        AND task_id NOT IN (SELECT task_id FROM task_jobs)
    `).run(...activeStatuses)

    const failedJobs = db.prepare(`
      UPDATE tasks SET status='error', error='任务队列重试失败，请重新创建任务', updated_at=datetime('now')
      WHERE task_id IN (SELECT task_id FROM task_jobs WHERE status='error')
        AND status IN (${activeStatuses.map(() => '?').join(',')})
    `).run(...activeStatuses)

    if (paused > 0 || recovered > 0 || created.changes > 0 || failed > 0 || failedJobs.changes > 0) {
      logger.warn({ paused, recovered, created: created.changes, failed: failed + failedJobs.changes }, 'task queue recovered interrupted jobs')
    }
    void this.kick()
  }

  private claimJob(): string | null {
    const db = useDb()
    for (let attempt = 0; attempt < 3; attempt++) {
      const candidate = db.prepare(`
        SELECT task_id, attempts, wait_started_at, created_at FROM task_jobs
        WHERE status='queued' AND next_run_at <= datetime('now') AND attempts < max_attempts
        ORDER BY ${queueOrderSql()}
        LIMIT 1
      `).get() as { task_id?: string, attempts?: number, wait_started_at?: string | null, created_at?: string | null } | undefined
      if (!candidate?.task_id) return null

      const info = db.prepare(`
      UPDATE task_jobs
      SET status='running', attempts=attempts + 1, locked_by=?, locked_at=datetime('now'),
          heartbeat_at=datetime('now'), claimed_at=datetime('now'), wait_started_at=NULL, updated_at=datetime('now')
        WHERE task_id = ? AND status='queued'
      `).run(this.workerId, candidate.task_id)
      if (info.changes > 0) {
        const waitStart = parseTimestamp(candidate.wait_started_at) ?? parseTimestamp(candidate.created_at)
        const waitMs = waitStart ? Math.max(0, Date.now() - waitStart.getTime()) : 0
        const retryWaitMs = Number(candidate.attempts || 0) > 0 ? waitMs : 0
        try {
          db.prepare(`
            UPDATE tasks
            SET queued_at = COALESCE(queued_at, created_at, datetime('now')),
                wait_total_ms = COALESCE(wait_total_ms, 0) + ?,
                retry_wait_total_ms = COALESCE(retry_wait_total_ms, 0) + ?,
                attempt_started_at = datetime('now')
            WHERE task_id = ?
          `).run(waitMs, retryWaitMs, candidate.task_id)
        } catch { /* timing bookkeeping is best effort */ }
        return candidate.task_id
      }
    }
    return null
  }

  private finishAttempt(taskId: string) {
    try {
      const row = useDb().prepare('SELECT attempt_started_at FROM tasks WHERE task_id = ?').get(taskId) as { attempt_started_at?: string | null } | undefined
      if (!row?.attempt_started_at) return
      const started = parseTimestamp(row.attempt_started_at)
      const elapsed = started ? Math.max(0, Date.now() - started.getTime()) : 0
      useDb().prepare(`
        UPDATE tasks
        SET active_total_ms = COALESCE(active_total_ms, 0) + ?, attempt_started_at = NULL
        WHERE task_id = ?
      `).run(elapsed, taskId)
    } catch { /* timing bookkeeping is best effort */ }
  }

  private discardAttempt(taskId: string) {
    try {
      useDb().prepare('UPDATE tasks SET attempt_started_at = NULL WHERE task_id = ?').run(taskId)
    } catch { /* timing bookkeeping is best effort */ }
  }

  async wake() {
    await this.kick()
  }

  private async kick() {
    if (this.pumping) return
    this.pumping = true
    try {
      while (true) {
        if (QueueControlService.isPaused()) break
        const config = await ConfigService.getConfig()
        const concurrency = Math.max(1, Number(config.concurrency) || 3)
        if (this.active >= concurrency) break

        const taskId = this.claimJob()
        if (!taskId) break

        const db = useDb()
        const claimedJob = db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(taskId) as { status?: string } | undefined
        if (claimedJob?.status !== 'running') {
          this.discardAttempt(taskId)
          if (claimedJob?.status === 'cancelled') cancelledTaskIds.delete(taskId)
          continue
        }

        let currentTask: TranslationTask | null
        try {
          currentTask = this.runner.getTask(taskId)
        } catch (error: any) {
          const message = String(error?.message || error || 'task lookup failed')
          logger.error({ err: error, taskId }, 'failed to load claimed task, releasing queue job')
          try {
            db.prepare(`
              UPDATE task_jobs
              SET status='error', last_error=?, locked_by=NULL, locked_at=NULL,
                  heartbeat_at=NULL, wait_started_at=NULL, updated_at=datetime('now')
              WHERE task_id = ? AND status='running'
            `).run(message, taskId)
          } catch { /* ignore job release failure */ }
          this.discardAttempt(taskId)
          continue
        }
        const currentStatus = String(currentTask?.status || '')
        if (isTaskCancelled(taskId) || currentStatus === 'cancelled') {
          db.prepare(`
            UPDATE task_jobs
            SET status='cancelled', locked_by=NULL, locked_at=NULL, heartbeat_at=NULL,
                wait_started_at=NULL, updated_at=datetime('now')
            WHERE task_id = ? AND status='running'
          `).run(taskId)
          this.discardAttempt(taskId)
          cancelledTaskIds.delete(taskId)
          continue
        }
        if (currentStatus === 'paused' || currentTask?.pauseRequested) {
          db.prepare("UPDATE task_jobs SET status='paused', locked_by=NULL, locked_at=NULL, heartbeat_at=NULL, updated_at=datetime('now') WHERE task_id = ? AND status='running'").run(taskId)
          this.discardAttempt(taskId)
          continue
        }
        if (isTerminalStatus(currentStatus)) {
          const jobStatus = currentStatus === 'error' ? 'error' : 'done'
          db.prepare("UPDATE task_jobs SET status=?, locked_by=NULL, locked_at=NULL, heartbeat_at=NULL, updated_at=datetime('now') WHERE task_id = ? AND status='running'").run(jobStatus, taskId)
          this.discardAttempt(taskId)
          continue
        }

        this.active++
        this.run(taskId)
      }
    } catch (error) {
      logger.error({ err: error }, 'failed to pump task queue')
    } finally {
      this.pumping = false
      this.scheduleWake()
    }
  }

  private scheduleWake() {
    if (this.wakeTimer) {
      clearTimeout(this.wakeTimer)
      this.wakeTimer = null
    }
    if (QueueControlService.isPaused()) return
    try {
      const row = useDb().prepare(`
        SELECT MIN(next_run_at) AS next_run_at
        FROM task_jobs
        WHERE status = 'queued' AND attempts < max_attempts
      `).get() as { next_run_at?: string } | undefined
      const next = parseTimestamp(row?.next_run_at)
      if (!next) return
      const delay = next.getTime() - Date.now()
      if (delay <= 0) return
      this.wakeTimer = setTimeout(() => {
        this.wakeTimer = null
        void this.kick()
      }, Math.min(delay, 2_147_483_647))
      this.wakeTimer.unref?.()
    } catch { /* scheduling is best effort */ }
  }

  private run(taskId: string) {
    const heartbeat = setInterval(() => {
      try {
        useDb().prepare("UPDATE task_jobs SET heartbeat_at=datetime('now'), updated_at=datetime('now') WHERE task_id = ? AND status='running'").run(taskId)
      } catch { /* ignore heartbeat failures */ }
    }, 10_000)
    this.heartbeats.set(taskId, heartbeat)

    this.runner.process(taskId, this.runtimeConfigs.get(taskId))
      .then(() => this.persistJobResult(taskId))
      .catch((error) => this.handleUnexpectedFailure(taskId, error))
      .finally(() => {
        this.finishAttempt(taskId)
        clearInterval(heartbeat)
        this.heartbeats.delete(taskId)
        this.runtimeConfigs.delete(taskId)
        this.active = Math.max(0, this.active - 1)
        void this.kick()
      })
  }

  private persistJobResult(taskId: string) {
    try {
      const db = useDb()
      const job = db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(taskId) as { status?: string } | undefined
      if (job?.status && job.status !== 'running') return
      const task = db.prepare('SELECT status FROM tasks WHERE task_id = ?').get(taskId) as { status?: string } | undefined
      const status = String(task?.status || 'error')
      const jobStatus = status === 'done' || status === 'review'
        ? 'done'
        : status === 'cancelled'
          ? 'cancelled'
          : status === 'paused'
            ? 'paused'
            : status === 'queued' || status === 'retrying'
              ? 'queued'
              : 'error'
      db.prepare("UPDATE task_jobs SET status=?, locked_by=NULL, locked_at=NULL, updated_at=datetime('now') WHERE task_id = ?").run(jobStatus, taskId)
    } catch { /* ignore job persistence failures */ }
  }

  private handleUnexpectedFailure(taskId: string, error: any) {
    const message = String(error?.message || error || 'unknown queue error')
    logger.error({ err: error, taskId }, 'task failed unexpectedly in queue')
    try {
      const db = useDb()
      const job = db.prepare('SELECT attempts, max_attempts, retry_policy_json FROM task_jobs WHERE task_id = ?').get(taskId) as { attempts?: number, max_attempts?: number, retry_policy_json?: string } | undefined
      const attempts = Number(job?.attempts || 1)
      const maxAttempts = Number(job?.max_attempts || 3)
      let policy: TaskRetryPolicy | null = null
      try { policy = normalizeTaskRetryPolicy(JSON.parse(String(job?.retry_policy_json || '{}'))) } catch { policy = null }
      const delay = policy ? retryDelaySeconds(policy, attempts) : Math.min(300, 15 * attempts)
      if (attempts < maxAttempts) {
        db.prepare("UPDATE task_jobs SET status='queued', next_run_at=datetime('now', ?), wait_started_at=datetime('now'), locked_by=NULL, locked_at=NULL, last_error=?, updated_at=datetime('now') WHERE task_id = ?")
          .run(`+${delay} seconds`, message, taskId)
      } else {
        db.prepare("UPDATE task_jobs SET status='error', last_error=?, locked_by=NULL, locked_at=NULL, updated_at=datetime('now') WHERE task_id = ?").run(message, taskId)
        const activeStatuses = ['queued', 'probing', 'extracting', 'extracting_audio', 'transcribing', 'ocr', 'parsing', 'translating', 'exporting']
        db.prepare(`UPDATE tasks SET status='error', error=?, updated_at=datetime('now') WHERE task_id = ? AND status IN (${activeStatuses.map(() => '?').join(',')})`)
          .run(message, taskId, ...activeStatuses)
      }
    } catch { /* ignore */ }
  }
}
