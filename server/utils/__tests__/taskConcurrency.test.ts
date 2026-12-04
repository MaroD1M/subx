import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-task-concurrency-'))
const originalWorkerId = process.env.SUBX_WORKER_ID
let db: any
let TaskQueue: typeof import('../taskQueue').TaskQueue
let QueueControlService: typeof import('../queueControl').QueueControlService
let ConfigService: typeof import('../config').ConfigService

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'test.db')
  db = (await import('../db')).useDb()
  TaskQueue = (await import('../taskQueue')).TaskQueue
  QueueControlService = (await import('../queueControl')).QueueControlService
  ConfigService = (await import('../config')).ConfigService
})

afterAll(() => {
  try { db?.close?.() } catch { /* ignore */ }
  if (originalWorkerId === undefined) delete process.env.SUBX_WORKER_ID
  else process.env.SUBX_WORKER_ID = originalWorkerId
  rmSync(tempRoot, { recursive: true, force: true })
})

beforeEach(async () => {
  QueueControlService.setPaused(false)
  db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '3', datetime('now'))").run()
  await ConfigService.getConfig(true)
})

afterEach(() => {
  QueueControlService.setPaused(true, 'task-concurrency-cleanup')
  db.prepare("DELETE FROM task_jobs WHERE task_id LIKE 'conc-%'").run()
  db.prepare("DELETE FROM tasks WHERE task_id LIKE 'conc-%'").run()
})

function insertQueuedTask(
  taskId: string,
  options: { due?: boolean, priority?: number, sortOrder?: number } = {}
) {
  const { due = true, priority = 0, sortOrder = 1 } = options
  const nextRunAt = due ? "datetime('now')" : "datetime('now', '+10 minutes')"
  db.prepare("INSERT INTO tasks (task_id, file_path, model, status, created_at) VALUES (?, '/tmp/demo.srt', 'm', 'queued', datetime('now'))").run(taskId)
  db.prepare(`
    INSERT INTO task_jobs (task_id, status, attempts, max_attempts, priority, sort_order, next_run_at, wait_started_at, created_at, updated_at)
    VALUES (?, 'queued', 0, 3, ?, ?, ${nextRunAt}, datetime('now'), datetime('now'), datetime('now'))
  `).run(taskId, priority, sortOrder)
}

function makeGatedQueue(workerId: string, started: string[], gates: Map<string, () => void>) {
  process.env.SUBX_WORKER_ID = workerId
  return new TaskQueue({
    getTask: taskId => ({ taskId, status: 'translating' } as any),
    process: async (taskId) => {
      started.push(taskId)
      await new Promise<void>((resolve) => { gates.set(taskId, resolve) })
      db.prepare("UPDATE tasks SET status = 'done' WHERE task_id = ?").run(taskId)
    }
  })
}

function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

describe('task queue cross-instance claiming', () => {
  it('does not claim the same queued task twice when two queues wake concurrently', async () => {
    QueueControlService.setPaused(true, 'task-concurrency-same-claim')
    insertQueuedTask('conc-same')
    const started: string[] = []
    const gates = new Map<string, () => void>()
    const queueA = makeGatedQueue('conc-worker-a', started, gates)
    const queueB = makeGatedQueue('conc-worker-b', started, gates)

    QueueControlService.setPaused(false)
    await Promise.all([queueA.wake(), queueB.wake()])

    await expect.poll(() => started.length, { timeout: 2000 }).toBe(1)
    await wait(120)
    expect(started).toEqual(['conc-same'])

    const job = db.prepare('SELECT status, attempts, locked_by, locked_at, heartbeat_at, claimed_at, wait_started_at FROM task_jobs WHERE task_id = ?').get('conc-same') as any
    expect(job).toMatchObject({
      status: 'running',
      attempts: 1,
      wait_started_at: null
    })
    expect(['conc-worker-a', 'conc-worker-b']).toContain(job.locked_by)
    expect(job.locked_at).toBeTruthy()
    expect(job.heartbeat_at).toBeTruthy()
    expect(job.claimed_at).toBeTruthy()

    gates.get('conc-same')?.()
    await expect.poll(
      () => (db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get('conc-same') as any)?.status,
      { timeout: 3000 }
    ).toBe('done')
    expect(started).toEqual(['conc-same'])
  })

  it('serializes claiming and only starts the next task after the current one completes', async () => {
    QueueControlService.setPaused(true, 'task-concurrency-serialize')
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '1', datetime('now'))").run()
    await ConfigService.getConfig(true)
    insertQueuedTask('conc-first', { sortOrder: 1 })
    insertQueuedTask('conc-next', { due: false, sortOrder: 2 })

    const started: string[] = []
    const gates = new Map<string, () => void>()
    const queueA = makeGatedQueue('conc-worker-a', started, gates)
    const queueB = makeGatedQueue('conc-worker-b', started, gates)

    QueueControlService.setPaused(false)
    await Promise.all([queueA.wake(), queueB.wake()])

    await expect.poll(() => started, { timeout: 2000 }).toEqual(['conc-first'])
    await wait(120)
    expect(started).toEqual(['conc-first'])
    expect((db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get('conc-next') as any)?.status).toBe('queued')
    expect((db.prepare('SELECT status FROM tasks WHERE task_id = ?').get('conc-next') as any)?.status).toBe('queued')

    gates.get('conc-first')?.()
    await expect.poll(
      () => (db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get('conc-first') as any)?.status,
      { timeout: 3000 }
    ).toBe('done')

    db.prepare("UPDATE task_jobs SET next_run_at = datetime('now', '-1 seconds') WHERE task_id = 'conc-next'").run()
    await Promise.all([queueA.wake(), queueB.wake()])

    await expect.poll(() => started.includes('conc-next'), { timeout: 3000 }).toBe(true)
    await wait(120)
    expect(started.filter(id => id === 'conc-first')).toHaveLength(1)
    expect(started.filter(id => id === 'conc-next')).toHaveLength(1)

    gates.get('conc-next')?.()
    await expect.poll(
      () => (db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get('conc-next') as any)?.status,
      { timeout: 3000 }
    ).toBe('done')
  })

  it('does not duplicate a recovered task when two queues recover and wake at the same time', async () => {
    QueueControlService.setPaused(true, 'task-concurrency-recovery')
    const taskId = 'conc-recovered'
    const deadPid = 2_147_483_647
    db.prepare(`
      INSERT INTO tasks (task_id, file_path, model, status, active_total_ms, attempt_started_at, created_at)
      VALUES (?, '/tmp/demo.srt', 'm', 'translating', 500, datetime('now', '-5 seconds'), datetime('now', '-30 seconds'))
    `).run(taskId)
    db.prepare(`
      INSERT INTO task_jobs (task_id, status, attempts, max_attempts, priority, sort_order, next_run_at, heartbeat_at, locked_by, locked_at, created_at, updated_at)
      VALUES (?, 'running', 1, 3, 0, 1, datetime('now'), datetime('now', '-10 minutes'), ?, datetime('now', '-10 minutes'), datetime('now', '-30 seconds'), datetime('now', '-10 minutes'))
    `).run(taskId, String(deadPid))

    const started: string[] = []
    const gates = new Map<string, () => void>()
    const queueA = makeGatedQueue('conc-worker-a', started, gates)
    const queueB = makeGatedQueue('conc-worker-b', started, gates)

    await Promise.all([queueA.recoverInterrupted(), queueB.recoverInterrupted()])

    expect((db.prepare('SELECT status, attempts, locked_by, heartbeat_at FROM task_jobs WHERE task_id = ?').get(taskId) as any)).toMatchObject({
      status: 'queued',
      attempts: 1,
      locked_by: null,
      heartbeat_at: null
    })
    expect((db.prepare('SELECT attempt_started_at FROM tasks WHERE task_id = ?').get(taskId) as any)?.attempt_started_at).toBeNull()

    QueueControlService.setPaused(false)
    await Promise.all([queueA.wake(), queueB.wake()])

    await expect.poll(() => started.length, { timeout: 2000 }).toBe(1)
    await wait(120)
    expect(started).toEqual([taskId])

    const job = db.prepare('SELECT status, attempts, locked_by, heartbeat_at FROM task_jobs WHERE task_id = ?').get(taskId) as any
    expect(job).toMatchObject({ status: 'running', attempts: 2 })
    expect(['conc-worker-a', 'conc-worker-b']).toContain(job.locked_by)
    expect(job.heartbeat_at).toBeTruthy()
    expect((db.prepare('SELECT attempt_started_at FROM tasks WHERE task_id = ?').get(taskId) as any)?.attempt_started_at).toBeTruthy()

    gates.get(taskId)?.()
    await expect.poll(
      () => (db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(taskId) as any)?.status,
      { timeout: 3000 }
    ).toBe('done')
    expect(started.filter(id => id === taskId)).toHaveLength(1)
  })

  it('keeps attempts, locks and heartbeats consistent when two queues claim different tasks', async () => {
    QueueControlService.setPaused(true, 'task-concurrency-metadata')
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('concurrency', '1', datetime('now'))").run()
    await ConfigService.getConfig(true)
    insertQueuedTask('conc-claim-a', { sortOrder: 1 })
    insertQueuedTask('conc-claim-b', { sortOrder: 2 })

    const started: string[] = []
    const gates = new Map<string, () => void>()
    const queueA = makeGatedQueue('conc-worker-a', started, gates)
    const queueB = makeGatedQueue('conc-worker-b', started, gates)

    QueueControlService.setPaused(false)
    await Promise.all([queueA.wake(), queueB.wake()])

    await expect.poll(() => started.slice().sort(), { timeout: 3000 }).toEqual(['conc-claim-a', 'conc-claim-b'])
    await wait(120)
    expect(started.slice().sort()).toEqual(['conc-claim-a', 'conc-claim-b'])

    const jobs = db.prepare(`
      SELECT task_id, status, attempts, locked_by, locked_at, heartbeat_at, claimed_at, wait_started_at
      FROM task_jobs WHERE task_id IN ('conc-claim-a', 'conc-claim-b') ORDER BY task_id
    `).all() as any[]
    expect(jobs).toHaveLength(2)
    for (const job of jobs) {
      expect(job).toMatchObject({ status: 'running', attempts: 1, wait_started_at: null })
      expect(job.locked_at).toBeTruthy()
      expect(job.heartbeat_at).toBeTruthy()
      expect(job.claimed_at).toBeTruthy()
    }
    expect(new Set(jobs.map(job => job.locked_by))).toEqual(new Set(['conc-worker-a', 'conc-worker-b']))

    for (const taskId of ['conc-claim-a', 'conc-claim-b']) {
      expect((db.prepare('SELECT attempt_started_at FROM tasks WHERE task_id = ?').get(taskId) as any)?.attempt_started_at).toBeTruthy()
    }

    gates.get('conc-claim-a')?.()
    gates.get('conc-claim-b')?.()
    await expect.poll(
      () => jobs.every(job => (db.prepare('SELECT status FROM task_jobs WHERE task_id = ?').get(job.task_id) as any)?.status === 'done'),
      { timeout: 3000 }
    ).toBe(true)

    const settled = db.prepare(`
      SELECT task_id, status, attempts, locked_by
      FROM task_jobs WHERE task_id IN ('conc-claim-a', 'conc-claim-b') ORDER BY task_id
    `).all() as any[]
    for (const job of settled) {
      expect(job).toMatchObject({ status: 'done', attempts: 1, locked_by: null })
    }
  })
})
