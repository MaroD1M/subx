import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-task-queue-perf-'))
const JOB_COUNT = 1000
const CLAIM_BUDGET_MS = 15_000
const RECOVERY_BUDGET_MS = 10_000
const TEST_TIMEOUT_MS = 45_000

let db: any
let TaskQueue: typeof import('../../server/utils/taskQueue').TaskQueue
let QueueControlService: typeof import('../../server/utils/queueControl').QueueControlService

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'perf.db')
  db = (await import('../../server/utils/db')).useDb()
  TaskQueue = (await import('../../server/utils/taskQueue')).TaskQueue
  QueueControlService = (await import('../../server/utils/queueControl')).QueueControlService
})

afterAll(() => {
  try { QueueControlService?.setPaused(false) } catch { /* ignore */ }
  try { db?.close?.() } catch { /* ignore */ }
  rmSync(tempRoot, { recursive: true, force: true })
})

function seedTasks(prefix: string, jobStatus: 'queued' | 'running') {
  const insertTask = db.prepare(`
    INSERT INTO tasks (task_id, file_path, model, status)
    VALUES (?, ?, 'perf-model', 'translating')
  `)
  const insertJob = jobStatus === 'running'
    ? db.prepare(`
        INSERT INTO task_jobs (
          task_id, status, attempts, max_attempts, next_run_at, locked_by, heartbeat_at,
          wait_started_at, priority, sort_order, created_at, updated_at
        ) VALUES (?, 'running', 0, 3, '2020-01-01 00:00:00', NULL, '2020-01-01 00:00:00',
          datetime('now'), ?, ?, datetime('now'), datetime('now'))
      `)
    : db.prepare(`
        INSERT INTO task_jobs (
          task_id, status, attempts, max_attempts, next_run_at, wait_started_at,
          priority, sort_order, created_at, updated_at
        ) VALUES (?, 'queued', 0, 3, '2020-01-01 00:00:00', datetime('now'),
          ?, ?, datetime('now'), datetime('now'))
      `)

  db.exec('BEGIN')
  try {
    for (let index = 0; index < JOB_COUNT; index += 1) {
      const taskId = `${prefix}-${String(index).padStart(4, '0')}`
      insertTask.run(taskId, `/tmp/${taskId}.mkv`)
      insertJob.run(taskId, index % 5, index)
    }
    db.exec('COMMIT')
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* ignore */ }
    throw error
  }
}

describe('task queue performance baseline', () => {
  it('claims 1000 queued jobs within the baseline budget without duplicates', async () => {
    QueueControlService.setPaused(false)
    db.prepare(`
      INSERT OR REPLACE INTO config (key, value, updated_at)
      VALUES ('concurrency', ?, datetime('now'))
    `).run(String(JOB_COUNT))
    seedTasks('claim', 'queued')

    const processed: string[] = []
    let resolveDrained: () => void = () => undefined
    const drained = new Promise<void>((resolve) => { resolveDrained = resolve })
    const queue = new TaskQueue({
      getTask: taskId => ({ taskId, status: 'translating' } as any),
      process: async (taskId) => {
        processed.push(taskId)
        db.prepare("UPDATE tasks SET status='done' WHERE task_id = ?").run(taskId)
        if (processed.length === JOB_COUNT) resolveDrained()
      }
    })

    const started = performance.now()
    await queue.wake()
    const claimElapsed = performance.now() - started
    await drained
    const totalElapsed = performance.now() - started
    console.info(
      `[perf] TaskQueue.wake claim ${JOB_COUNT} jobs: ${claimElapsed.toFixed(1)} ms (drained ${totalElapsed.toFixed(1)} ms)`
    )

    expect(processed).toHaveLength(JOB_COUNT)
    expect(new Set(processed).size).toBe(JOB_COUNT)
    expect(claimElapsed).toBeLessThan(CLAIM_BUDGET_MS)

    await expect.poll(
      () => Number((db.prepare(`
        SELECT COUNT(*) AS count FROM task_jobs
        WHERE status = 'done' AND task_id LIKE 'claim-%'
      `).get() as any)?.count || 0),
      { timeout: 30_000 }
    ).toBe(JOB_COUNT)

    const attempts = db.prepare(`
      SELECT COALESCE(SUM(attempts), 0) AS total, COALESCE(MAX(attempts), 0) AS max
      FROM task_jobs WHERE task_id LIKE 'claim-%'
    `).get() as { total?: number, max?: number }
    expect(Number(attempts.total || 0)).toBe(JOB_COUNT)
    expect(Number(attempts.max || 0)).toBe(1)
  }, TEST_TIMEOUT_MS)

  it('recovers 1000 interrupted running jobs within the baseline budget', async () => {
    QueueControlService.setPaused(true, 'perf-recovery')
    seedTasks('recover', 'running')
    const queue = new TaskQueue({
      getTask: () => null,
      process: async () => undefined
    })

    const started = performance.now()
    await queue.recoverInterrupted()
    const elapsed = performance.now() - started
    console.info(`[perf] TaskQueue.recoverInterrupted ${JOB_COUNT} jobs: ${elapsed.toFixed(1)} ms`)

    const recovered = db.prepare(`
      SELECT COUNT(*) AS count FROM task_jobs
      WHERE status = 'queued' AND task_id LIKE 'recover-%'
    `).get() as { count?: number }
    const stillRunning = db.prepare(`
      SELECT COUNT(*) AS count FROM task_jobs
      WHERE status = 'running' AND task_id LIKE 'recover-%'
    `).get() as { count?: number }

    expect(Number(recovered.count || 0)).toBe(JOB_COUNT)
    expect(Number(stillRunning.count || 0)).toBe(0)
    expect(elapsed).toBeLessThan(RECOVERY_BUDGET_MS)

    QueueControlService.setPaused(false)
  }, TEST_TIMEOUT_MS)
})
