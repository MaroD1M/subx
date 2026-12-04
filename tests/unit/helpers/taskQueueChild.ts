import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { useDb } from '../../../server/utils/db'
import { TaskQueue } from '../../../server/utils/taskQueue'
import { QueueControlService } from '../../../server/utils/queueControl'

const mode = process.env.SUBX_CHILD_MODE || ''
const resultPath = process.env.SUBX_CHILD_RESULT || ''
const readyPath = process.env.SUBX_CHILD_READY || ''
const goPath = process.env.SUBX_CHILD_GO || ''
const stopPath = process.env.SUBX_CHILD_STOP || ''

// Crash-recovery scenarios rely on production's PID-based liveness check. When
// the parent does not pin a worker id, fall back to the same default TaskQueue
// uses so the lock records this process's real PID.
if (!process.env.SUBX_WORKER_ID) process.env.SUBX_WORKER_ID = String(process.pid)
const workerId = process.env.SUBX_WORKER_ID

const POLL_MS = 20
const FILE_TIMEOUT_MS = 10_000

function writeResult(payload: Record<string, unknown>) {
  if (!resultPath) throw new Error('SUBX_CHILD_RESULT is required')
  const tempPath = `${resultPath}.${process.pid}.tmp`
  writeFileSync(tempPath, JSON.stringify(payload))
  renameSync(tempPath, resultPath)
}

function writeMarker(path: string, content: string) {
  const tempPath = `${path}.${process.pid}.tmp`
  writeFileSync(tempPath, content)
  renameSync(tempPath, path)
}

function waitForFile(path: string, timeoutMs = FILE_TIMEOUT_MS): Promise<void> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    const timer = setInterval(() => {
      if (existsSync(path)) {
        clearInterval(timer)
        resolve()
        return
      }
      if (Date.now() - startedAt >= timeoutMs) {
        clearInterval(timer)
        reject(new Error(`timed out waiting for ${path}`))
      }
    }, POLL_MS)
  })
}

function markReady() {
  if (readyPath) writeFileSync(readyPath, 'ready')
}

async function waitForGo() {
  if (goPath) await waitForFile(goPath)
}

// Resolves only via process exit. Keeping the interval alive also keeps this
// child running while the fake runner owns a claimed job.
function waitForStopOrTermination(): Promise<void> {
  return new Promise(() => {
    const exit = () => process.exit(0)
    if (stopPath) {
      const timer = setInterval(() => {
        if (existsSync(stopPath)) {
          clearInterval(timer)
          exit()
        }
      }, POLL_MS)
    }
    process.once('SIGTERM', exit)
    process.once('SIGINT', exit)
  })
}

async function runClaim() {
  const db = useDb()
  const exitAfterClaim = process.env.SUBX_CHILD_EXIT_AFTER_CLAIM === '1'
  let claimed = false
  let running: Promise<void> = Promise.resolve()

  const queue = new TaskQueue({
    getTask: (taskId) => {
      const row = db.prepare('SELECT status FROM tasks WHERE task_id = ?').get(taskId) as { status?: string } | undefined
      return { taskId, status: row?.status || 'queued' } as any
    },
    process: (taskId) => {
      claimed = true
      writeResult({ mode, workerId, pid: process.pid, claimed: true, taskId })
      if (exitAfterClaim) {
        // Simulate an owner dying mid-run: the job stays 'running' with this
        // process's lock and no release/finish bookkeeping is performed.
        process.exit(0)
      }
      running = waitForStopOrTermination()
      return running
    }
  })

  markReady()
  await waitForGo()
  await queue.wake()

  if (!claimed) {
    writeResult({ mode, workerId, pid: process.pid, claimed: false })
    process.exit(0)
  }

  await running
}

async function runRecover() {
  const db = useDb()
  const queue = new TaskQueue({ getTask: () => null, process: async () => undefined })
  const leavePaused = process.env.SUBX_CHILD_LEAVE_PAUSED === '1'

  // Keep production recovery isolated from its own best-effort kick so the
  // parent can observe the recovered state before a separate child claims it.
  QueueControlService.setPaused(true, 'process-recover')
  markReady()
  await waitForGo()
  await queue.recoverInterrupted()

  const jobs = db.prepare(`
    SELECT task_id, status, attempts, max_attempts, locked_by, locked_at,
           heartbeat_at, claimed_at, wait_started_at, next_run_at, last_error
    FROM task_jobs ORDER BY task_id
  `).all()
  const tasks = db.prepare(`
    SELECT task_id, status, attempt_started_at, active_total_ms
    FROM tasks ORDER BY task_id
  `).all()

  if (!leavePaused) QueueControlService.setPaused(false)
  writeResult({ mode, workerId, pid: process.pid, jobs, tasks })
  process.exit(0)
}

async function runDrain() {
  const db = useDb()
  const gateDir = process.env.SUBX_CHILD_GATE_DIR || ''
  const expected = Math.max(1, Number(process.env.SUBX_CHILD_EXPECTED || 1))
  const spans: Array<{ taskId: string, startAt: number, endAt: number, pid: number }> = []

  const queue = new TaskQueue({
    getTask: (taskId) => {
      const row = db.prepare('SELECT status FROM tasks WHERE task_id = ?').get(taskId) as { status?: string } | undefined
      return { taskId, status: row?.status || 'queued' } as any
    },
    process: async (taskId) => {
      const startAt = Date.now()
      if (gateDir) writeMarker(join(gateDir, `${taskId}.start`), String(startAt))
      if (gateDir) await waitForFile(join(gateDir, `${taskId}.release`))
      db.prepare("UPDATE tasks SET status='done', updated_at=datetime('now') WHERE task_id = ?").run(taskId)
      const endAt = Date.now()
      if (gateDir) writeMarker(join(gateDir, `${taskId}.end`), String(endAt))
      spans.push({ taskId, startAt, endAt, pid: process.pid })
    }
  })

  markReady()
  await waitForGo()
  await queue.wake()

  const deadline = Date.now() + FILE_TIMEOUT_MS
  while (Date.now() < deadline) {
    const pending = db.prepare("SELECT COUNT(*) AS count FROM task_jobs WHERE status IN ('queued', 'running')").get() as { count?: number } | undefined
    if (Number(pending?.count || 0) === 0 && spans.length >= expected) break
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  if (spans.length < expected) throw new Error(`processed ${spans.length}/${expected} jobs`)

  writeResult({ mode, workerId, pid: process.pid, spans, processed: spans.length })
  process.exit(0)
}

async function main() {
  if (!resultPath) throw new Error('SUBX_CHILD_RESULT is required')
  if (mode === 'claim') {
    await runClaim()
    return
  }
  if (mode === 'recover') {
    await runRecover()
    return
  }
  if (mode === 'drain') {
    await runDrain()
    return
  }
  throw new Error(`unknown child mode: ${mode}`)
}

main().catch((error) => {
  try {
    writeResult({ mode, workerId, pid: process.pid, error: String(error?.stack || error) })
  } catch { /* ignore result write failure */ }
  process.exit(1)
})
