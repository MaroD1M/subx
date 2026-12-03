import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-task-batches-'))
let db: any
let TaskBatchService: typeof import('../taskBatches').TaskBatchService

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'test.db')
  db = (await import('../db')).useDb()
  TaskBatchService = (await import('../taskBatches')).TaskBatchService
})

afterAll(() => {
  try { db?.close?.() } catch { /* ignore */ }
  rmSync(tempRoot, { recursive: true, force: true })
})

describe('task batches', () => {
  it('creates a scheduled batch and refreshes progress from tasks', () => {
    const batch = TaskBatchService.create({
      name: 'Batch A',
      priority: 5,
      scheduledAt: new Date(Date.now() + 60_000).toISOString(),
      retryPolicy: { maxAttempts: 4 }
    })
    expect(batch.status).toBe('scheduled')
    expect(batch.priority).toBe(5)
    expect(batch.retryPolicy.maxAttempts).toBe(4)

    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('b1', '/tmp/a.srt', 'm', 'done', ?)").run(batch.id)
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('b2', '/tmp/b.srt', 'm', 'error', ?)").run(batch.id)
    const refreshed = TaskBatchService.refresh(batch.id)!
    expect(refreshed.taskCount).toBe(2)
    expect(refreshed.completedCount).toBe(1)
    expect(refreshed.failedCount).toBe(1)
    expect(refreshed.status).toBe('completed')
  })

  it('updates priority, schedule and retry policy for queued jobs', () => {
    const batch = TaskBatchService.create({ name: 'Batch Update' })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('u1', '/tmp/u1.srt', 'm', 'queued', ?)").run(batch.id)
    db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, batch_id) VALUES ('u1', 'queued', 1, 4, ?)").run(batch.id)
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('u2', '/tmp/u2.srt', 'm', 'queued', ?)").run(batch.id)
    db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, batch_id) VALUES ('u2', 'running', 1, 9, ?)").run(batch.id)
    const scheduledAt = new Date(Date.now() + 120_000).toISOString()
    const updated = TaskBatchService.update(batch.id, {
      priority: 12,
      scheduledAt,
      retryPolicy: { maxAttempts: 5, baseSeconds: 45 }
    })!
    expect(updated.priority).toBe(12)
    expect(updated.status).toBe('scheduled')
    expect(updated.retryPolicy.maxAttempts).toBe(5)
    const job = db.prepare("SELECT priority, sort_order, scheduled_at, max_attempts FROM task_jobs WHERE task_id = 'u1'").get() as any
    expect(job.priority).toBe(12)
    expect(job.max_attempts).toBe(5)
    expect(job.scheduled_at).toBeTruthy()
    expect(Number(job.sort_order)).toBeGreaterThan(0)
    const running = db.prepare("SELECT priority, sort_order FROM task_jobs WHERE task_id = 'u2'").get() as any
    expect(running.priority).toBe(1)
    expect(running.sort_order).toBe(9)
  })

  it('pauses and resumes only queued jobs in the batch', () => {
    const batch = TaskBatchService.create({ name: 'Batch B' })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('p1', '/tmp/p1.srt', 'm', 'queued', ?)").run(batch.id)
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('p2', '/tmp/p2.srt', 'm', 'translating', ?)").run(batch.id)
    db.prepare("INSERT INTO task_jobs (task_id, status, batch_id) VALUES ('p1', 'queued', ?)").run(batch.id)
    db.prepare("INSERT INTO task_jobs (task_id, status, batch_id) VALUES ('p2', 'running', ?)").run(batch.id)

    TaskBatchService.pause(batch.id)
    expect(db.prepare("SELECT status FROM task_jobs WHERE task_id = 'p1'").get()).toEqual({ status: 'paused' })
    expect(db.prepare("SELECT status FROM task_jobs WHERE task_id = 'p2'").get()).toEqual({ status: 'running' })

    const resumed = TaskBatchService.resume(batch.id)!
    expect(resumed.status).toBe('running')
    expect(db.prepare("SELECT status FROM task_jobs WHERE task_id = 'p1'").get()).toEqual({ status: 'queued' })
  })

  it('does not reset queued job next_run_at when scheduledAt is unchanged', () => {
    const batch = TaskBatchService.create({ name: 'Batch Backoff' })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('n1', '/tmp/n1.srt', 'm', 'queued', ?)").run(batch.id)
    const nextRunAt = '2099-01-01 00:00:00'
    db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, attempts, max_attempts, next_run_at, batch_id) VALUES ('n1', 'queued', 1, 1, 1, 5, ?, ?)").run(nextRunAt, batch.id)

    TaskBatchService.update(batch.id, { priority: 3, retryPolicy: { maxAttempts: 6 } })

    const job = db.prepare("SELECT next_run_at, priority, max_attempts FROM task_jobs WHERE task_id = 'n1'").get() as any
    expect(job.next_run_at).toBe(nextRunAt)
    expect(job.priority).toBe(3)
    expect(job.max_attempts).toBe(6)
  })

  it('resets queued job next_run_at only when scheduledAt really changes', () => {
    const batch = TaskBatchService.create({ name: 'Batch Reschedule' })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('n2', '/tmp/n2.srt', 'm', 'queued', ?)").run(batch.id)
    db.prepare("INSERT INTO task_jobs (task_id, status, next_run_at, batch_id) VALUES ('n2', 'queued', '2099-01-01 00:00:00', ?)").run(batch.id)
    const scheduledAt = new Date(Date.now() + 5 * 60_000).toISOString()

    TaskBatchService.update(batch.id, { scheduledAt })

    const job = db.prepare("SELECT next_run_at FROM task_jobs WHERE task_id = 'n2'").get() as any
    expect(job.next_run_at).not.toBe('2099-01-01 00:00:00')
  })

  it('ignores pause/resume on terminal batches without reviving jobs', () => {
    for (const terminal of ['cancelled', 'completed', 'failed'] as const) {
      const batch = TaskBatchService.create({ name: `Batch ${terminal}` })
      db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES (?, '/tmp/t.srt', 'm', 'queued', ?)")
        .run(`terminal-job-${terminal}`, batch.id)
      db.prepare("INSERT INTO task_jobs (task_id, status, batch_id) VALUES (?, 'paused', ?)")
        .run(`terminal-job-${terminal}`, batch.id)
      db.prepare("UPDATE task_batches SET status = ? WHERE id = ?").run(terminal, batch.id)

      TaskBatchService.pause(batch.id)
      expect(db.prepare("SELECT status FROM task_jobs WHERE task_id = ?").get(`terminal-job-${terminal}`)).toEqual({ status: 'paused' })
      TaskBatchService.resume(batch.id)
      expect(db.prepare("SELECT status FROM task_jobs WHERE task_id = ?").get(`terminal-job-${terminal}`)).toEqual({ status: 'paused' })
      expect(db.prepare("SELECT status FROM task_batches WHERE id = ?").get(batch.id)).toEqual({ status: terminal })
    }
  })

  it('cancels an old empty batch instead of leaving it queued', () => {
    const batch = TaskBatchService.create({ name: 'Empty Batch' })
    db.prepare("UPDATE task_batches SET created_at = datetime('now', '-2 minutes') WHERE id = ?").run(batch.id)

    const refreshed = TaskBatchService.refresh(batch.id)

    expect(refreshed?.status).toBe('cancelled')
  })

  it('marks job and task as error when maxAttempts is not greater than attempts', () => {
    const batch = TaskBatchService.create({ name: 'Batch Limits' })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('m1', '/tmp/m1.srt', 'm', 'queued', ?)").run(batch.id)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, batch_id) VALUES ('m1', 'queued', 3, 5, ?)").run(batch.id)

    TaskBatchService.update(batch.id, { retryPolicy: { maxAttempts: 2 } })

    const job = db.prepare("SELECT status, attempts, max_attempts, last_error FROM task_jobs WHERE task_id = 'm1'").get() as any
    expect(job.status).toBe('error')
    expect(Number(job.attempts)).toBe(3)
    expect(Number(job.max_attempts)).toBe(2)
    expect(job.last_error).toBeTruthy()
    const task = db.prepare("SELECT status, error FROM tasks WHERE task_id = 'm1'").get() as any
    expect(task.status).toBe('error')
    expect(task.error).toBeTruthy()
  })

  it('settles queued wait time on pause and restarts wait on resume', () => {
    const batch = TaskBatchService.create({ name: 'Batch Wait' })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id, wait_total_ms, retry_wait_total_ms) VALUES ('w1', '/tmp/w1.srt', 'm', 'queued', ?, 100, 50)").run(batch.id)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, wait_started_at, batch_id) VALUES ('w1', 'queued', 1, datetime('now', '-5 seconds'), ?)").run(batch.id)

    TaskBatchService.pause(batch.id)

    const pausedTask = db.prepare("SELECT wait_total_ms, retry_wait_total_ms FROM tasks WHERE task_id = 'w1'").get() as any
    expect(Number(pausedTask.wait_total_ms)).toBeGreaterThanOrEqual(4_000)
    expect(Number(pausedTask.retry_wait_total_ms)).toBeGreaterThanOrEqual(4_000)
    expect(db.prepare("SELECT status, wait_started_at FROM task_jobs WHERE task_id = 'w1'").get()).toEqual({ status: 'paused', wait_started_at: null })

    const settledWait = Number(pausedTask.wait_total_ms)
    TaskBatchService.resume(batch.id)

    const resumedJob = db.prepare("SELECT status, wait_started_at FROM task_jobs WHERE task_id = 'w1'").get() as any
    expect(resumedJob.status).toBe('queued')
    expect(resumedJob.wait_started_at).toBeTruthy()
    expect(Number((db.prepare("SELECT wait_total_ms FROM tasks WHERE task_id = 'w1'").get() as any).wait_total_ms)).toBe(settledWait)
  })

  it('settles first-attempt wait without counting retry wait', () => {
    const batch = TaskBatchService.create({ name: 'Batch First Wait' })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id, wait_total_ms, retry_wait_total_ms) VALUES ('w2', '/tmp/w2.srt', 'm', 'queued', ?, 0, 10)").run(batch.id)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, wait_started_at, batch_id) VALUES ('w2', 'queued', 0, datetime('now', '-3 seconds'), ?)").run(batch.id)

    TaskBatchService.pause(batch.id)

    const task = db.prepare("SELECT wait_total_ms, retry_wait_total_ms FROM tasks WHERE task_id = 'w2'").get() as any
    expect(Number(task.wait_total_ms)).toBeGreaterThanOrEqual(2_500)
    expect(Number(task.retry_wait_total_ms)).toBe(10)
  })

  it('does not revive paused jobs that already exhausted attempts', () => {
    const batch = TaskBatchService.create({ name: 'Batch Exhausted' })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, batch_id) VALUES ('m2', '/tmp/m2.srt', 'm', 'queued', ?)").run(batch.id)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, batch_id) VALUES ('m2', 'paused', 3, 3, ?)").run(batch.id)
    db.prepare("UPDATE task_batches SET status = 'paused' WHERE id = ?").run(batch.id)

    TaskBatchService.resume(batch.id)

    expect(db.prepare("SELECT status FROM task_jobs WHERE task_id = 'm2'").get()).toEqual({ status: 'error' })
    expect(db.prepare("SELECT status FROM tasks WHERE task_id = 'm2'").get()).toEqual({ status: 'error' })
  })

})
