import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-task-queue-'))
let db: any
let TaskQueue: typeof import('../taskQueue').TaskQueue
let loadWaitingJobs: typeof import('../taskQueue').loadWaitingJobs
let reorderWaitingTask: typeof import('../taskQueue').reorderWaitingTask
let QueueReorderError: typeof import('../taskQueue').QueueReorderError
let isTaskCancelled: typeof import('../taskState').isTaskCancelled
let cancelledTaskIds: typeof import('../taskState').cancelledTaskIds
let QueueControlService: typeof import('../queueControl').QueueControlService
let ConfigService: typeof import('../config').ConfigService

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'test.db')
  db = (await import('../db')).useDb()
  const taskQueue = await import('../taskQueue')
  TaskQueue = taskQueue.TaskQueue
  loadWaitingJobs = taskQueue.loadWaitingJobs
  reorderWaitingTask = taskQueue.reorderWaitingTask
  QueueReorderError = taskQueue.QueueReorderError
  isTaskCancelled = (await import('../taskState')).isTaskCancelled
  cancelledTaskIds = (await import('../taskState')).cancelledTaskIds
  QueueControlService = (await import('../queueControl')).QueueControlService
  ConfigService = (await import('../config')).ConfigService
})

afterAll(() => {
  try { db?.close?.() } catch { /* ignore */ }
  rmSync(tempRoot, { recursive: true, force: true })
})

describe('task queue', () => {
  it('pauses a running task without cancelling it', async () => {
    let finishProcess: any = null
    const queue = new TaskQueue({
      getTask: () => ({ taskId: 'queue-pause', status: 'translating' } as any),
      process: () => new Promise<void>((resolve) => { finishProcess = resolve })
    })

    db.prepare(`
      INSERT INTO tasks (task_id, file_path, model, status, progress)
      VALUES ('queue-pause', '/tmp/demo.srt', 'test-model', 'transcribing', 20)
    `).run()

    await queue.add('queue-pause')
    await expect.poll(() => queue.isActive('queue-pause'), { timeout: 2000 }).toBe(true)
    expect(queue.pause('queue-pause')).toEqual({ paused: false, pending: true })
    expect((db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get('queue-pause') as any).status).toBe('running')
    expect(isTaskCancelled('queue-pause')).toBe(false)

    db.prepare("UPDATE tasks SET status = 'paused' WHERE task_id = 'queue-pause'").run()
    finishProcess?.()
    await expect.poll(
      () => (db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get('queue-pause') as any)?.status,
      { timeout: 2000 }
    ).toBe('paused')
  })

  it('pauses a queued task immediately', () => {
    db.prepare("INSERT INTO task_jobs (task_id, status) VALUES ('queue-queued-pause', 'queued')").run()
    const queue = new TaskQueue({
      getTask: () => null,
      process: async () => undefined
    })

    expect(queue.pause('queue-queued-pause')).toEqual({ paused: true, pending: false })
    expect((db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get('queue-queued-pause') as any).status).toBe('paused')
  })

  it('claims higher priority jobs first when concurrency is limited', async () => {
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '1', datetime('now'))").run()
    const order: string[] = []
    const processed = new Set<string>()
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: processed.has(taskId) ? 'done' : 'queued' } as any),
      process: async (taskId) => {
        order.push(taskId)
        await new Promise(resolve => setTimeout(resolve, 40))
        processed.add(taskId)
      }
    })
    for (const [taskId, priority] of [['priority-low', 0], ['priority-high', 10]] as const) {
      db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(taskId)
      db.prepare("INSERT INTO task_jobs (task_id, status, priority, next_run_at) VALUES (?, 'queued', ?, datetime('now'))").run(taskId, priority)
    }
    await queue.wake()
    await expect.poll(() => order.length, { timeout: 3000 }).toBe(2)
    expect(order).toEqual(['priority-high', 'priority-low'])
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
  })

  it('uses priority changes for jobs that are already queued', async () => {
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '1', datetime('now'))").run()
    const order: string[] = []
    const processed = new Set<string>()
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: processed.has(taskId) ? 'done' : 'queued' } as any),
      process: async (taskId) => {
        order.push(taskId)
        await new Promise(resolve => setTimeout(resolve, 40))
        processed.add(taskId)
      }
    })
    for (const taskId of ['priority-updated-low', 'priority-updated-high']) {
      db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(taskId)
      db.prepare("INSERT INTO task_jobs (task_id, status, priority, next_run_at) VALUES (?, 'queued', 0, datetime('now'))").run(taskId)
    }
    db.prepare("UPDATE task_jobs SET priority = 30 WHERE task_id = 'priority-updated-high'").run()

    await queue.wake()
    await expect.poll(() => order.length, { timeout: 3000 }).toBe(2)
    expect(order).toEqual(['priority-updated-high', 'priority-updated-low'])
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
  })

  it('does not claim a job before its scheduled time', async () => {
    const processed: string[] = []
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: processed.includes(taskId) ? 'done' : 'queued' } as any),
      process: async (taskId) => { processed.push(taskId) }
    })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('scheduled-task', '/tmp/demo.srt', 'm', 'queued')").run()
    await queue.add('scheduled-task', undefined, { scheduledAt: new Date(Date.now() + 60_000).toISOString() })
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(processed).not.toContain('scheduled-task')

    db.prepare("UPDATE task_jobs SET next_run_at = datetime('now', '-1 seconds') WHERE task_id = 'scheduled-task'").run()
    await queue.wake()
    await expect.poll(() => processed, { timeout: 2000 }).toContain('scheduled-task')
  })

  it('pauses claiming new jobs until the queue is resumed', async () => {
    QueueControlService.setPaused(true, 'test')
    const processed: string[] = []
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: processed.includes(taskId) ? 'done' : 'queued' } as any),
      process: async (taskId) => { processed.push(taskId) }
    })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('paused-queue-task', '/tmp/demo.srt', 'm', 'queued')").run()
    await queue.add('paused-queue-task')
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(processed).not.toContain('paused-queue-task')

    QueueControlService.setPaused(false)
    await queue.wake()
    await expect.poll(() => processed, { timeout: 2000 }).toContain('paused-queue-task')
  })

  it('keeps claim order aligned with listing positions for same priority and second', async () => {
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '1', datetime('now'))").run()
    QueueControlService.setPaused(true, 'test-order')
    const ids = ['order-a', 'order-b', 'order-c']
    for (const taskId of ids) {
      db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(taskId)
    }
    const processed = new Set<string>()
    const order: string[] = []
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: processed.has(taskId) ? 'done' : 'queued' } as any),
      process: async (taskId) => {
        order.push(taskId)
        await new Promise(resolve => setTimeout(resolve, 20))
        processed.add(taskId)
      }
    })
    await queue.addMany(ids.map(taskId => ({ taskId, options: { priority: 5 } })))
    db.prepare(`UPDATE task_jobs SET next_run_at = '2020-01-01 00:00:00' WHERE task_id IN (${ids.map(() => '?').join(',')})`).run(...ids)
    expect(loadWaitingJobs().filter(job => ids.includes(job.task_id)).map(job => job.task_id)).toEqual(ids)

    QueueControlService.setPaused(false)
    await queue.wake()
    await expect.poll(() => order.length, { timeout: 3000 }).toBe(3)
    expect(order).toEqual(ids)
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
  })

  it('writes every addMany entry before starting to claim', async () => {
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
    const ids = ['many-a', 'many-b', 'many-c']
    for (const taskId of ids) {
      db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(taskId)
    }
    let countAtFirstClaim = 0
    const processed = new Set<string>()
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: processed.has(taskId) ? 'done' : 'queued' } as any),
      process: async (taskId) => {
        if (!countAtFirstClaim) {
          countAtFirstClaim = Number((db.prepare(`SELECT COUNT(*) AS count FROM task_jobs WHERE task_id IN (${ids.map(() => '?').join(',')})`).get(...ids) as any)?.count || 0)
        }
        processed.add(taskId)
      }
    })
    await queue.addMany(ids.map(taskId => ({ taskId })))
    await expect.poll(() => countAtFirstClaim, { timeout: 2000 }).toBe(3)
    await expect.poll(() => processed.size, { timeout: 2000 }).toBe(3)
    db.prepare("DELETE FROM task_jobs WHERE task_id LIKE 'many-%'").run()
    db.prepare("DELETE FROM tasks WHERE task_id LIKE 'many-%'").run()
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
  })

  it('reorders waiting jobs within the same priority', () => {
    for (const taskId of ['same-1', 'same-2', 'same-3']) {
      db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(taskId)
      db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, next_run_at) VALUES (?, 'queued', 5, ?, '2020-01-01 00:00:00')")
        .run(taskId, Number(taskId.slice(-1)))
    }
    reorderWaitingTask('same-3', 'same-1', 'before')
    expect(loadWaitingJobs().filter(job => job.task_id.startsWith('same-')).map(job => job.task_id))
      .toEqual(['same-3', 'same-1', 'same-2'])
    db.prepare("DELETE FROM task_jobs WHERE task_id LIKE 'same-%'").run()
    db.prepare("DELETE FROM tasks WHERE task_id LIKE 'same-%'").run()
  })

  it('reorders across priorities without rewriting other groups', () => {
    for (const [taskId, priority, sortOrder] of [['cross-1', 0, 1], ['cross-2', 10, 1], ['cross-3', 10, 2]] as const) {
      db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(taskId)
      db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, next_run_at) VALUES (?, 'queued', ?, ?, '2020-01-01 00:00:00')")
        .run(taskId, priority, sortOrder)
    }
    reorderWaitingTask('cross-1', 'cross-2', 'after')
    const jobs = loadWaitingJobs().filter(job => job.task_id.startsWith('cross-'))
    expect(jobs.map(job => job.task_id)).toEqual(['cross-2', 'cross-1', 'cross-3'])
    expect(Number(jobs.find(job => job.task_id === 'cross-1')?.priority)).toBe(10)
    expect(Number(jobs.find(job => job.task_id === 'cross-3')?.priority)).toBe(10)
    db.prepare("DELETE FROM task_jobs WHERE task_id LIKE 'cross-%'").run()
    db.prepare("DELETE FROM tasks WHERE task_id LIKE 'cross-%'").run()
  })

  it('resequences a priority group when there is no sort gap', () => {
    for (const taskId of ['gap-1', 'gap-2', 'gap-3']) {
      db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(taskId)
      db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, next_run_at) VALUES (?, 'queued', 7, 1, '2020-01-01 00:00:00')").run(taskId)
    }
    reorderWaitingTask('gap-3', 'gap-1', 'after')
    const jobs = loadWaitingJobs().filter(job => job.task_id.startsWith('gap-'))
    expect(jobs.map(job => job.task_id)).toEqual(['gap-1', 'gap-3', 'gap-2'])
    expect(jobs.map(job => Number(job.sort_order))).toEqual([1, 2, 3])
    db.prepare("DELETE FROM task_jobs WHERE task_id LIKE 'gap-%'").run()
    db.prepare("DELETE FROM tasks WHERE task_id LIKE 'gap-%'").run()
  })

  it('returns 409 when the reorder target already started running', () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('target-running-move', '/tmp/demo.srt', 'm', 'queued')").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, next_run_at) VALUES ('target-running-move', 'queued', 0, 1, '2020-01-01 00:00:00')").run()
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('target-running', '/tmp/demo.srt', 'm', 'translating')").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order) VALUES ('target-running', 'running', 0, 2)").run()
    try {
      reorderWaitingTask('target-running-move', 'target-running', 'before')
      throw new Error('expected reorder to fail')
    } catch (error) {
      expect(error).toBeInstanceOf(QueueReorderError)
      expect((error as InstanceType<typeof QueueReorderError>).statusCode).toBe(409)
    }
    db.prepare("DELETE FROM task_jobs WHERE task_id IN ('target-running-move', 'target-running')").run()
    db.prepare("DELETE FROM tasks WHERE task_id IN ('target-running-move', 'target-running')").run()
  })

  it('tracks first queue time plus wait and active totals', async () => {
    QueueControlService.setPaused(true, 'test-timing')
    const processed = new Set<string>()
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: processed.has(taskId) ? 'done' : 'queued' } as any),
      process: async (taskId) => {
        await new Promise(resolve => setTimeout(resolve, 40))
        db.prepare("UPDATE tasks SET status = 'done' WHERE task_id = ?").run(taskId)
        processed.add(taskId)
      }
    })
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, created_at) VALUES ('timing-task', '/tmp/demo.srt', 'm', 'queued', datetime('now', '-10 seconds'))").run()
    await queue.add('timing-task', undefined, { priority: 999 })
    db.prepare("UPDATE task_jobs SET created_at = datetime('now', '-5 seconds'), wait_started_at = datetime('now', '-5 seconds'), updated_at = datetime('now', '-5 seconds') WHERE task_id = 'timing-task'").run()
    QueueControlService.setPaused(false)
    await queue.wake()
    await expect.poll(() => processed.has('timing-task'), { timeout: 3000 }).toBe(true)
    await expect.poll(() => Number((db.prepare("SELECT active_total_ms FROM tasks WHERE task_id = 'timing-task'").get() as any)?.active_total_ms || 0), { timeout: 2000 }).toBeGreaterThan(0)
    const task = db.prepare("SELECT queued_at, wait_total_ms, retry_wait_total_ms, attempt_started_at FROM tasks WHERE task_id = 'timing-task'").get() as any
    expect(task.queued_at).toBeTruthy()
    expect(Number(task.wait_total_ms)).toBeGreaterThanOrEqual(4_000)
    expect(Number(task.retry_wait_total_ms)).toBe(0)
    expect(task.attempt_started_at).toBeNull()
    expect((db.prepare("SELECT wait_started_at FROM task_jobs WHERE task_id = 'timing-task'").get() as any)?.wait_started_at).toBeNull()
  })

  it('claims a queued task and supports cancellation', async () => {
    let finishProcess: any = null
    const queue = new TaskQueue({
      getTask: () => ({ taskId: 'queue-task', status: 'queued' } as any),
      process: () => new Promise<void>((resolve) => { finishProcess = resolve })
    })

    await queue.add('queue-task')
    await expect.poll(() => queue.isActive('queue-task'), { timeout: 2000 }).toBe(true)

    expect(queue.cancel('queue-task')).toBe(true)
    expect(isTaskCancelled('queue-task')).toBe(true)

    finishProcess?.()
    await new Promise(resolve => setTimeout(resolve, 20))
  })

  it('does not reset a running job when it is added again', async () => {
    QueueControlService.setPaused(true, 'test-running-add')
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('running-readd', '/tmp/demo.srt', 'm', 'translating')").run()
    db.prepare(`
      INSERT INTO task_jobs (task_id, status, attempts, max_attempts, priority, sort_order, next_run_at, locked_by, locked_at, heartbeat_at, wait_started_at)
      VALUES ('running-readd', 'running', 2, 5, 7, 3, '2020-01-01 00:00:00', 'worker-a', '2020-01-01 00:00:01', '2020-01-01 00:00:02', '2020-01-01 00:00:03')
    `).run()
    cancelledTaskIds.add('running-readd')
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })

    await queue.add('running-readd', undefined, { priority: 99 })

    const job = db.prepare("SELECT status, attempts, max_attempts, priority, sort_order, locked_by, heartbeat_at, wait_started_at FROM task_jobs WHERE task_id = 'running-readd'").get() as any
    expect(job).toMatchObject({
      status: 'running', attempts: 2, max_attempts: 5, priority: 7, sort_order: 3,
      locked_by: 'worker-a', heartbeat_at: '2020-01-01 00:00:02', wait_started_at: '2020-01-01 00:00:03'
    })
    expect(isTaskCancelled('running-readd')).toBe(true)
    cancelledTaskIds.delete('running-readd')
    QueueControlService.setPaused(false)
    db.prepare("DELETE FROM task_jobs WHERE task_id = 'running-readd'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'running-readd'").run()
  })

  it('keeps the cancellation marker when a queued job is cancelled and settles its wait', () => {
    QueueControlService.setPaused(true, 'test-cancel-wait')
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, wait_total_ms) VALUES ('cancel-wait', '/tmp/demo.srt', 'm', 'queued', 100)").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, wait_started_at) VALUES ('cancel-wait', 'queued', 0, datetime('now', '-3 seconds'))").run()
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })

    expect(queue.cancel('cancel-wait')).toBe(true)
    expect(isTaskCancelled('cancel-wait')).toBe(true)
    expect(Number((db.prepare("SELECT wait_total_ms FROM tasks WHERE task_id = 'cancel-wait'").get() as any)?.wait_total_ms)).toBeGreaterThanOrEqual(2_500)
    expect((db.prepare("SELECT status, wait_started_at FROM task_jobs WHERE task_id = 'cancel-wait'").get() as any)).toEqual({ status: 'cancelled', wait_started_at: null })

    cancelledTaskIds.delete('cancel-wait')
    QueueControlService.setPaused(false)
    db.prepare("DELETE FROM task_jobs WHERE task_id = 'cancel-wait'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'cancel-wait'").run()
  })

  it('rolls back a claim when cancellation wins the race', async () => {
    QueueControlService.setPaused(false)
    const processed: string[] = []
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('claim-race', '/tmp/demo.srt', 'm', 'queued')").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, priority, next_run_at) VALUES ('claim-race', 'queued', 0, datetime('now'))").run()
    cancelledTaskIds.add('claim-race')
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: 'queued' } as any),
      process: async (taskId) => { processed.push(taskId) }
    })

    await queue.wake()
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(processed).not.toContain('claim-race')
    expect((db.prepare("SELECT status FROM task_jobs WHERE task_id = 'claim-race'").get() as any)?.status).toBe('cancelled')
    expect(isTaskCancelled('claim-race')).toBe(false)

    db.prepare("DELETE FROM task_jobs WHERE task_id = 'claim-race'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'claim-race'").run()
  })

  it('does not rewrite a cancelled task claim as done', async () => {
    QueueControlService.setPaused(false)
    const processed: string[] = []
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('claimed-cancelled', '/tmp/demo.srt', 'm', 'cancelled')").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, priority, next_run_at) VALUES ('claimed-cancelled', 'queued', 0, datetime('now'))").run()
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: 'cancelled' } as any),
      process: async (taskId) => { processed.push(taskId) }
    })

    await queue.wake()
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(processed).not.toContain('claimed-cancelled')
    expect((db.prepare("SELECT status FROM task_jobs WHERE task_id = 'claimed-cancelled'").get() as any)?.status).toBe('cancelled')

    db.prepare("DELETE FROM task_jobs WHERE task_id = 'claimed-cancelled'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'claimed-cancelled'").run()
  })

  it('orders waiting jobs by sort_order before next_run_at', () => {
    for (const [taskId, sortOrder, nextRunAt] of [
      ['sort-first', 1, '2026-01-02 00:00:00'],
      ['sort-second', 2, '2026-01-01 00:00:00']
    ] as const) {
      db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(taskId)
      db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, next_run_at) VALUES (?, 'queued', 5, ?, ?)").run(taskId, sortOrder, nextRunAt)
    }
    expect(loadWaitingJobs().filter(job => job.task_id.startsWith('sort-')).map(job => job.task_id))
      .toEqual(['sort-first', 'sort-second'])
    db.prepare("DELETE FROM task_jobs WHERE task_id LIKE 'sort-%'").run()
    db.prepare("DELETE FROM tasks WHERE task_id LIKE 'sort-%'").run()
  })

  it('recovers only stale running jobs and settles their current attempt', async () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES ('recover-healthy', '/tmp/demo.srt', 'm', 'translating', 0, datetime('now', '-5 seconds'))").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at) VALUES ('recover-healthy', 'running', 1, 3, datetime('now'))").run()
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES ('recover-stale', '/tmp/demo.srt', 'm', 'translating', 1000, datetime('now', '-4 seconds'))").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at) VALUES ('recover-stale', 'running', 1, 3, datetime('now', '-10 minutes'))").run()
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })
    QueueControlService.setPaused(true, 'test-recover')

    await queue.recoverInterrupted()

    const healthyTask = db.prepare("SELECT attempt_started_at FROM tasks WHERE task_id = 'recover-healthy'").get() as any
    expect(healthyTask.attempt_started_at).toBeTruthy()
    expect((db.prepare("SELECT status FROM task_jobs WHERE task_id = 'recover-healthy'").get() as any)?.status).toBe('running')
    const staleTask = db.prepare("SELECT active_total_ms, attempt_started_at FROM tasks WHERE task_id = 'recover-stale'").get() as any
    expect(Number(staleTask.active_total_ms)).toBeGreaterThanOrEqual(4_000)
    expect(staleTask.attempt_started_at).toBeNull()
    const staleJob = db.prepare("SELECT status, wait_started_at FROM task_jobs WHERE task_id = 'recover-stale'").get() as any
    expect(staleJob.status).toBe('queued')
    expect(staleJob.wait_started_at).toBeTruthy()

    QueueControlService.setPaused(false)
    db.prepare("DELETE FROM task_jobs WHERE task_id LIKE 'recover-%'").run()
    db.prepare("DELETE FROM tasks WHERE task_id LIKE 'recover-%'").run()
  })

  it('reopens jobs owned by this worker on startup even when the heartbeat is fresh', async () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES ('recover-startup', '/tmp/demo.srt', 'm', 'translating', 0, datetime('now', '-5 seconds'))").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at, locked_by) VALUES ('recover-startup', 'running', 1, 3, datetime('now'), ?)").run(String(process.pid))
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })
    QueueControlService.setPaused(true, 'test-recover-startup')

    await queue.recoverInterrupted({ startup: true })

    expect((db.prepare("SELECT status, locked_by, wait_started_at FROM task_jobs WHERE task_id = 'recover-startup'").get() as any)).toMatchObject({
      status: 'queued',
      locked_by: null
    })
    expect((db.prepare("SELECT attempt_started_at FROM tasks WHERE task_id = 'recover-startup'").get() as any)?.attempt_started_at).toBeNull()

    QueueControlService.setPaused(false)
    db.prepare("DELETE FROM task_jobs WHERE task_id = 'recover-startup'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'recover-startup'").run()
  })

  it('marks exhausted stale jobs and tasks as error instead of requeueing forever', async () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES ('recover-exhausted', '/tmp/demo.srt', 'm', 'translating', 0, datetime('now', '-2 seconds'))").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at) VALUES ('recover-exhausted', 'running', 3, 3, datetime('now', '-10 minutes'))").run()
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })
    QueueControlService.setPaused(true, 'test-recover-exhausted')

    await queue.recoverInterrupted()

    expect((db.prepare("SELECT status FROM task_jobs WHERE task_id = 'recover-exhausted'").get() as any)?.status).toBe('error')
    expect((db.prepare("SELECT status, attempt_started_at, active_total_ms FROM tasks WHERE task_id = 'recover-exhausted'").get() as any)).toMatchObject({ status: 'error', attempt_started_at: null })
    expect(Number((db.prepare("SELECT active_total_ms FROM tasks WHERE task_id = 'recover-exhausted'").get() as any)?.active_total_ms)).toBeGreaterThanOrEqual(1_000)

    QueueControlService.setPaused(false)
    db.prepare("DELETE FROM task_jobs WHERE task_id = 'recover-exhausted'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'recover-exhausted'").run()
  })

  it('does not resurrect a running job whose task was already cancelled', async () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES ('recover-cancelled', '/tmp/demo.srt', 'm', 'cancelled', 0, datetime('now', '-2 seconds'))").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at, locked_by) VALUES ('recover-cancelled', 'running', 1, 3, datetime('now'), ?)").run(String(process.pid))
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })
    QueueControlService.setPaused(true, 'test-recover-cancelled')

    await queue.recoverInterrupted({ startup: true })

    expect((db.prepare("SELECT status FROM task_jobs WHERE task_id = 'recover-cancelled'").get() as any)?.status).toBe('cancelled')
    expect((db.prepare("SELECT status FROM tasks WHERE task_id = 'recover-cancelled'").get() as any)?.status).toBe('cancelled')

    QueueControlService.setPaused(false)
    db.prepare("DELETE FROM task_jobs WHERE task_id = 'recover-cancelled'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'recover-cancelled'").run()
  })

  it('honours pause_requested_at when recovering a running job', async () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, attempt_started_at, pause_requested_at) VALUES ('recover-paused', '/tmp/demo.srt', 'm', 'transcribing', datetime('now', '-2 seconds'), datetime('now'))").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at) VALUES ('recover-paused', 'running', 1, 3, datetime('now'))").run()
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })
    QueueControlService.setPaused(true, 'test-recover-paused')

    await queue.recoverInterrupted()

    expect((db.prepare("SELECT status FROM task_jobs WHERE task_id = 'recover-paused'").get() as any)?.status).toBe('paused')
    expect((db.prepare("SELECT status, pause_requested_at, attempt_started_at FROM tasks WHERE task_id = 'recover-paused'").get() as any)).toMatchObject({ status: 'paused', pause_requested_at: null, attempt_started_at: null })

    QueueControlService.setPaused(false)
    db.prepare("DELETE FROM task_jobs WHERE task_id = 'recover-paused'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'recover-paused'").run()
  })

  it('preserves attempts and sort_order when a queued job is added again', async () => {
    QueueControlService.setPaused(true, 'test-queued-readd')
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('queued-readd', '/tmp/demo.srt', 'm', 'queued')").run()
    db.prepare(`
      INSERT INTO task_jobs (task_id, status, attempts, max_attempts, priority, sort_order, next_run_at, wait_started_at)
      VALUES ('queued-readd', 'queued', 2, 5, 7, 3, '2020-01-01 00:00:00', '2020-01-01 00:00:03')
    `).run()
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })

    await queue.add('queued-readd', undefined, { priority: 99 })

    const job = db.prepare('SELECT status, attempts, max_attempts, priority, sort_order FROM task_jobs WHERE task_id = ?').get('queued-readd') as any
    expect(job).toMatchObject({ status: 'queued', attempts: 2, max_attempts: 3, sort_order: 3 })

    QueueControlService.setPaused(false)
    db.prepare("DELETE FROM task_jobs WHERE task_id = 'queued-readd'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'queued-readd'").run()
  })

  it('still resets attempts and sort_order when a paused job is added again', async () => {
    QueueControlService.setPaused(true, 'test-paused-readd')
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('paused-readd', '/tmp/demo.srt', 'm', 'paused')").run()
    db.prepare(`
      INSERT INTO task_jobs (task_id, status, attempts, max_attempts, priority, sort_order, next_run_at)
      VALUES ('paused-readd', 'paused', 2, 5, 7, 9, '2020-01-01 00:00:00')
    `).run()
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })

    await queue.add('paused-readd', undefined, { priority: 7 })

    const job = db.prepare('SELECT status, attempts, sort_order FROM task_jobs WHERE task_id = ?').get('paused-readd') as any
    expect(job.status).toBe('queued')
    expect(job.attempts).toBe(0)
    expect(Number(job.sort_order)).toBeGreaterThan(9)

    QueueControlService.setPaused(false)
    db.prepare("DELETE FROM task_jobs WHERE task_id = 'paused-readd'").run()
    db.prepare("DELETE FROM tasks WHERE task_id = 'paused-readd'").run()
  })

  it('releases a claimed job when getTask throws and keeps pumping the next task', async () => {
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
    QueueControlService.setPaused(false)
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('claim-throws', '/tmp/demo.srt', 'm', 'queued')").run()
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('good-after-throw', '/tmp/demo.srt', 'm', 'queued')").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, next_run_at) VALUES ('claim-throws', 'queued', 0, 1, datetime('now'))").run()
    db.prepare("INSERT INTO task_jobs (task_id, status, priority, sort_order, next_run_at) VALUES ('good-after-throw', 'queued', 0, 2, datetime('now'))").run()

    const processed = new Set<string>()
    const queue = new TaskQueue({
      getTask: (taskId) => {
        if (taskId === 'claim-throws') throw new Error('task was deleted')
        return { taskId, status: processed.has(taskId) ? 'done' : 'queued' } as any
      },
      process: async (taskId) => { processed.add(taskId) }
    })

    await queue.wake()
    await expect.poll(() => processed.has('good-after-throw'), { timeout: 3000 }).toBe(true)

    const badJob = db.prepare(`
      SELECT status, last_error, locked_by, locked_at, heartbeat_at, wait_started_at
      FROM task_jobs WHERE task_id = 'claim-throws'
    `).get() as any
    expect(badJob.status).toBe('error')
    expect(badJob.last_error).toContain('task was deleted')
    expect(badJob.locked_by).toBeNull()
    expect(badJob.locked_at).toBeNull()
    expect(badJob.heartbeat_at).toBeNull()
    expect(badJob.wait_started_at).toBeNull()
    expect((db.prepare("SELECT attempt_started_at FROM tasks WHERE task_id = 'claim-throws'").get() as any)?.attempt_started_at).toBeNull()

    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
    db.prepare("DELETE FROM task_jobs WHERE task_id IN ('claim-throws', 'good-after-throw')").run()
    db.prepare("DELETE FROM tasks WHERE task_id IN ('claim-throws', 'good-after-throw')").run()
  })

  it.each([
    ['done', 'done'],
    ['review', 'done'],
    ['error', 'error'],
    ['cancelled', 'cancelled']
  ] as const)('does not requeue a running job whose task is already terminal (%s)', async (taskStatus, expectedJobStatus) => {
    const taskId = `recover-terminal-${taskStatus}`
    QueueControlService.setPaused(true, 'test-recover-terminal')
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES (?, '/tmp/demo.srt', 'm', ?, 0, datetime('now', '-3 seconds'))").run(taskId, taskStatus)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at, locked_by) VALUES (?, 'running', 1, 3, datetime('now'), ?)").run(taskId, String(process.pid))
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })

    await queue.recoverInterrupted()

    expect((db.prepare('SELECT status, locked_by, heartbeat_at, wait_started_at FROM task_jobs WHERE task_id = ?').get(taskId) as any)).toMatchObject({
      status: expectedJobStatus,
      locked_by: null,
      heartbeat_at: null,
      wait_started_at: null
    })
    expect((db.prepare('SELECT status, attempt_started_at FROM tasks WHERE task_id = ?').get(taskId) as any)).toMatchObject({
      status: taskStatus,
      attempt_started_at: null
    })
    expect(Number((db.prepare('SELECT active_total_ms FROM tasks WHERE task_id = ?').get(taskId) as any)?.active_total_ms)).toBeGreaterThanOrEqual(2_500)

    db.prepare('DELETE FROM task_jobs WHERE task_id = ?').run(taskId)
    db.prepare('DELETE FROM tasks WHERE task_id = ?').run(taskId)
    QueueControlService.setPaused(false)
  })

  it('does not resurrect or duplicate paused tasks and jobs during recovery', async () => {
    QueueControlService.setPaused(true, 'test-recover-paused-keep')
    const pausedJobId = 'recover-paused-existing-job'
    const pausedTaskOnlyId = 'recover-paused-task-only'
    const pausedRunningId = 'recover-paused-running'
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'paused')").run(pausedJobId)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at, wait_started_at) VALUES (?, 'paused', 2, 3, datetime('now'), datetime('now'))").run(pausedJobId)
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'paused')").run(pausedTaskOnlyId)
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES (?, '/tmp/demo.srt', 'm', 'paused', 0, datetime('now', '-2 seconds'))").run(pausedRunningId)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at, locked_by) VALUES (?, 'running', 1, 3, datetime('now'), ?)").run(pausedRunningId, String(process.pid))
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })

    await queue.recoverInterrupted()
    await queue.recoverInterrupted()

    expect((db.prepare('SELECT status, attempts FROM task_jobs WHERE task_id = ?').get(pausedJobId) as any)).toMatchObject({
      status: 'paused',
      attempts: 2
    })
    expect((db.prepare('SELECT COUNT(*) AS count FROM task_jobs WHERE task_id = ?').get(pausedTaskOnlyId) as any)?.count).toBe(0)
    expect((db.prepare('SELECT status, locked_by, wait_started_at FROM task_jobs WHERE task_id = ?').get(pausedRunningId) as any)).toMatchObject({
      status: 'paused',
      locked_by: null,
      wait_started_at: null
    })
    expect((db.prepare('SELECT status, attempt_started_at FROM tasks WHERE task_id = ?').get(pausedRunningId) as any)).toMatchObject({
      status: 'paused',
      attempt_started_at: null
    })
    const pausedIds = [pausedJobId, pausedTaskOnlyId, pausedRunningId]
    expect((db.prepare(`SELECT COUNT(*) AS count FROM task_jobs WHERE task_id IN (${pausedIds.map(() => '?').join(',')})`).get(...pausedIds) as any)?.count).toBe(2)

    db.prepare(`DELETE FROM task_jobs WHERE task_id IN (${pausedIds.map(() => '?').join(',')})`).run(...pausedIds)
    db.prepare(`DELETE FROM tasks WHERE task_id IN (${pausedIds.map(() => '?').join(',')})`).run(...pausedIds)
    QueueControlService.setPaused(false)
  })

  it('recovers a fresh-heartbeat job owned by a dead PID but leaves a live owner alone', async () => {
    QueueControlService.setPaused(true, 'test-recover-owner')
    const deadPid = 2_147_483_647
    const deadId = 'recover-dead-owner'
    const liveId = 'recover-live-owner'
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES (?, '/tmp/demo.srt', 'm', 'translating', 0, datetime('now', '-2 seconds'))").run(deadId)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at, locked_by) VALUES (?, 'running', 1, 3, datetime('now'), ?)").run(deadId, String(deadPid))
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES (?, '/tmp/demo.srt', 'm', 'translating', 0, datetime('now', '-2 seconds'))").run(liveId)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at, locked_by) VALUES (?, 'running', 1, 3, datetime('now'), ?)").run(liveId, String(process.pid))
    const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })

    await queue.recoverInterrupted()

    expect((db.prepare('SELECT status, locked_by, wait_started_at FROM task_jobs WHERE task_id = ?').get(deadId) as any)).toMatchObject({
      status: 'queued',
      locked_by: null
    })
    expect((db.prepare('SELECT wait_started_at FROM task_jobs WHERE task_id = ?').get(deadId) as any)?.wait_started_at).toBeTruthy()
    expect((db.prepare('SELECT attempt_started_at FROM tasks WHERE task_id = ?').get(deadId) as any)?.attempt_started_at).toBeNull()
    expect((db.prepare('SELECT status, locked_by FROM task_jobs WHERE task_id = ?').get(liveId) as any)).toMatchObject({
      status: 'running',
      locked_by: String(process.pid)
    })
    expect((db.prepare('SELECT attempt_started_at FROM tasks WHERE task_id = ?').get(liveId) as any)?.attempt_started_at).toBeTruthy()

    const ids = [deadId, liveId]
    db.prepare(`DELETE FROM task_jobs WHERE task_id IN (${ids.map(() => '?').join(',')})`).run(...ids)
    db.prepare(`DELETE FROM tasks WHERE task_id IN (${ids.map(() => '?').join(',')})`).run(...ids)
    QueueControlService.setPaused(false)
  })

  it('does not start a duplicate or the next task while a recovered job runs at concurrency 1', async () => {
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '1', datetime('now'))").run()
    QueueControlService.setPaused(true, 'test-recover-serialize')
    const deadPid = 2_147_483_647
    const recoveredId = 'recover-serialize'
    const nextId = 'recover-serialize-next'
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at) VALUES (?, '/tmp/demo.srt', 'm', 'translating', 0, datetime('now', '-2 seconds'))").run(recoveredId)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, heartbeat_at, locked_by, priority, next_run_at) VALUES (?, 'running', 1, 3, datetime('now'), ?, 0, datetime('now'))").run(recoveredId, String(deadPid))
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(nextId)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, priority, sort_order, next_run_at) VALUES (?, 'queued', 0, 3, -1, 1, datetime('now'))").run(nextId)

    let finishRecovered: any = null
    const started: string[] = []
    const queue = new TaskQueue({
      getTask: (taskId) => ({ taskId, status: taskId === recoveredId ? 'translating' : 'queued' } as any),
      process: async (taskId) => {
        started.push(taskId)
        if (taskId === recoveredId) {
          await new Promise<void>(resolve => { finishRecovered = resolve })
        }
        db.prepare("UPDATE tasks SET status = 'done' WHERE task_id = ?").run(taskId)
      }
    })

    await queue.recoverInterrupted()
    expect((db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(recoveredId) as any)?.status).toBe('queued')

    await ConfigService.getConfig(true)
    QueueControlService.setPaused(false)
    await queue.wake()
    await expect.poll(() => started.filter(id => id === recoveredId).length, { timeout: 2000 }).toBe(1)
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(started).toEqual([recoveredId])
    expect((db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(nextId) as any)?.status).toBe('queued')

    finishRecovered?.()
    await expect.poll(() => started.includes(nextId), { timeout: 3000 }).toBe(true)
    expect(started.filter(id => id === recoveredId).length).toBe(1)
    await expect.poll(
      () => [recoveredId, nextId].every(id => (db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(id) as any)?.status === 'done'),
      { timeout: 3000 }
    ).toBe(true)

    const ids = [recoveredId, nextId]
    db.prepare(`DELETE FROM task_jobs WHERE task_id IN (${ids.map(() => '?').join(',')})`).run(...ids)
    db.prepare(`DELETE FROM tasks WHERE task_id IN (${ids.map(() => '?').join(',')})`).run(...ids)
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
    await ConfigService.getConfig(true)
  })

  it('marks the final failed attempt as error instead of requeueing it forever', async () => {
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
    QueueControlService.setPaused(false)
    const taskId = 'recover-fail-exhausted'
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES (?, '/tmp/demo.srt', 'm', 'queued')").run(taskId)
    db.prepare("INSERT INTO task_jobs (task_id, status, attempts, max_attempts, priority, sort_order, next_run_at) VALUES (?, 'queued', 2, 3, 0, 1, datetime('now'))").run(taskId)
    const queue = new TaskQueue({
      getTask: (id) => ({ taskId: id, status: 'translating' } as any),
      process: async () => { throw new Error('provider exploded') }
    })

    await queue.wake()
    await expect.poll(
      () => (db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(taskId) as any)?.status,
      { timeout: 3000 }
    ).toBe('error')

    expect((db.prepare('SELECT status, attempts, max_attempts, last_error FROM task_jobs WHERE task_id = ?').get(taskId) as any)).toMatchObject({
      status: 'error',
      attempts: 3,
      max_attempts: 3
    })
    expect(String((db.prepare('SELECT last_error FROM task_jobs WHERE task_id = ?').get(taskId) as any)?.last_error)).toContain('provider exploded')
    expect((db.prepare('SELECT status, error FROM tasks WHERE task_id = ?').get(taskId) as any)).toMatchObject({
      status: 'error'
    })
    expect(String((db.prepare('SELECT error FROM tasks WHERE task_id = ?').get(taskId) as any)?.error)).toContain('provider exploded')

    db.prepare('DELETE FROM task_jobs WHERE task_id = ?').run(taskId)
    db.prepare('DELETE FROM tasks WHERE task_id = ?').run(taskId)
  })
})
