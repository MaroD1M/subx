import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const helperPath = fileURLToPath(new URL('./helpers/taskQueueChild.ts', import.meta.url))
const viteNodeBin = join(repoRoot, 'node_modules/.bin/vite-node')
const vitestConfigPath = join(repoRoot, 'vitest.config.ts')

const TEST_TIMEOUT_MS = 15_000
const CHILD_TIMEOUT_MS = 10_000
const POLL_MS = 20
const DEAD_PID = 2_147_483_647

const dirs: string[] = []
const active = new Set<ChildProcess>()

let tempRoot: string
let dbPath: string
let db: any

interface ClaimResult {
  mode: string
  workerId: string
  pid: number
  claimed?: boolean
  taskId?: string
  error?: string
}

interface JobState {
  task_id: string
  status: string
  attempts: number
  max_attempts: number
  locked_by: string | null
  locked_at: string | null
  heartbeat_at: string | null
  claimed_at: string | null
  wait_started_at: string | null
  next_run_at: string
  last_error?: string | null
}

interface TaskState {
  task_id: string
  status: string
  attempt_started_at: string | null
  active_total_ms: number
}

interface RecoverResult {
  mode: string
  workerId: string
  pid: number
  jobs?: JobState[]
  tasks?: TaskState[]
  error?: string
}

interface ChildHandle {
  child: ChildProcess
  resultPath: string
  readyPath: string
  goPath: string
  stopPath: string
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>
  stderr: () => string
}

interface SpawnOptions {
  dir: string
  name: string
  mode: 'claim' | 'recover'
  workerId?: string
  extraEnv?: Record<string, string>
}

function spawnWorker(options: SpawnOptions): ChildHandle {
  const resultPath = join(options.dir, `${options.name}.result.json`)
  const readyPath = join(options.dir, `${options.name}.ready`)
  const goPath = join(options.dir, 'go')
  const stopPath = join(options.dir, 'stop')

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DB_PATH: dbPath,
    SUBX_CHILD_MODE: options.mode,
    SUBX_CHILD_RESULT: resultPath,
    SUBX_CHILD_READY: readyPath,
    SUBX_CHILD_GO: goPath,
    SUBX_CHILD_STOP: stopPath,
    SUBX_CHILD_NAME: options.name,
    ...options.extraEnv
  }
  if (options.workerId) env.SUBX_WORKER_ID = options.workerId
  else delete env.SUBX_WORKER_ID

  const child = spawn(viteNodeBin, ['-c', vitestConfigPath, helperPath], {
    cwd: repoRoot,
    env,
    stdio: ['ignore', 'ignore', 'pipe']
  })
  active.add(child)

  let stderr = ''
  child.stderr?.on('data', (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-8000)
  })

  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once('exit', (code, signal) => {
      active.delete(child)
      resolve({ code, signal })
    })
  })

  return { child, resultPath, readyPath, goPath, stopPath, exited, stderr: () => stderr }
}

function createWorkDir(label: string): string {
  const dir = join(tempRoot, `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(dir, { recursive: true })
  dirs.push(dir)
  return dir
}

async function waitForFile(path: string, timeoutMs = CHILD_TIMEOUT_MS): Promise<void> {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (existsSync(path)) return
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  throw new Error(`timed out waiting for ${path}`)
}

async function waitForResult<T>(worker: ChildHandle): Promise<T> {
  await waitForFile(worker.resultPath)
  return JSON.parse(readFileSync(worker.resultPath, 'utf-8')) as T
}

async function waitForReady(workers: ChildHandle[]): Promise<void> {
  await Promise.all(workers.map((worker) => waitForFile(worker.readyPath)))
}

function triggerGo(workers: ChildHandle[]): void {
  writeFileSync(workers[0].goPath, 'go')
}

function stopGroup(workers: ChildHandle[]): void {
  if (workers.length) writeFileSync(workers[0].stopPath, 'stop')
}

function seedQueuedJob(taskId: string, options: { taskStatus?: string, maxAttempts?: number } = {}) {
  const { taskStatus = 'queued', maxAttempts = 3 } = options
  db.prepare(`
    INSERT INTO tasks (task_id, file_path, model, status, created_at, updated_at)
    VALUES (?, '/tmp/demo.srt', 'test-model', ?, datetime('now'), datetime('now'))
  `).run(taskId, taskStatus)
  db.prepare(`
    INSERT INTO task_jobs (
      task_id, status, attempts, max_attempts, next_run_at, wait_started_at,
      priority, sort_order, created_at, updated_at
    ) VALUES (?, 'queued', 0, ?, datetime('now'), datetime('now'), 0, 1, datetime('now'), datetime('now'))
  `).run(taskId, maxAttempts)
}

function seedRunningJob(taskId: string, options: {
  taskStatus?: string
  pauseRequestedAt?: string | null
  attempts?: number
  maxAttempts?: number
  sortOrder?: number
  lockedBy?: number | string
  lockedAt?: string | null
  heartbeatAt?: string | null
  includeTask?: boolean
} = {}) {
  const {
    taskStatus = 'translating',
    pauseRequestedAt = null,
    attempts = 1,
    maxAttempts = 3,
    sortOrder = 1,
    lockedBy = DEAD_PID,
    lockedAt = null,
    heartbeatAt = null,
    includeTask = true
  } = options
  if (includeTask) {
    db.prepare(`
      INSERT INTO tasks (
        task_id, file_path, model, status, pause_requested_at, attempt_started_at,
        created_at, updated_at
      ) VALUES (?, '/tmp/demo.srt', 'test-model', ?, ?, datetime('now'), datetime('now'), datetime('now'))
    `).run(taskId, taskStatus, pauseRequestedAt)
  }
  db.prepare(`
    INSERT INTO task_jobs (
      task_id, status, attempts, max_attempts, next_run_at, locked_by, locked_at,
      heartbeat_at, claimed_at, wait_started_at, priority, sort_order, created_at, updated_at
    ) VALUES (?, 'running', ?, ?, datetime('now'), ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')), datetime('now'), NULL, 0, ?, datetime('now'), datetime('now'))
  `).run(taskId, attempts, maxAttempts, String(lockedBy), lockedAt, heartbeatAt, sortOrder)
}

function makeHeartbeatStale(taskId: string, minutes = 10) {
  db.prepare(`
    UPDATE task_jobs
    SET heartbeat_at = datetime('now', ?), updated_at = datetime('now')
    WHERE task_id = ?
  `).run(`-${minutes} minutes`, taskId)
}

function makeHeartbeatOld(taskId: string, seconds: number) {
  db.prepare(`
    UPDATE task_jobs
    SET heartbeat_at = datetime('now', ?), updated_at = datetime('now')
    WHERE task_id = ?
  `).run(`-${seconds} seconds`, taskId)
}

function getJob(taskId: string): JobState {
  return db.prepare(`
    SELECT task_id, status, attempts, max_attempts, locked_by, locked_at, heartbeat_at,
           claimed_at, wait_started_at, next_run_at, last_error
    FROM task_jobs WHERE task_id = ?
  `).get(taskId) as JobState
}

function getTask(taskId: string): TaskState {
  return db.prepare(`
    SELECT task_id, status, attempt_started_at, active_total_ms
    FROM tasks WHERE task_id = ?
  `).get(taskId) as TaskState
}

function isProcessAlive(pid: number | undefined): boolean {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error: any) {
    return error?.code === 'EPERM'
  }
}

async function raceClaims(count: number, prefix: string) {
  const dir = createWorkDir(prefix)
  const workers = Array.from({ length: count }, (_, index) => spawnWorker({
    dir,
    name: `worker-${index}`,
    mode: 'claim',
    workerId: `${prefix}-worker-${index}`
  }))

  await waitForReady(workers)
  triggerGo(workers)
  const settled = await Promise.all(workers.map((worker) => waitForResult<ClaimResult>(worker)))
  return { workers, settled }
}

async function recoverInChild(
  workerId = 'recover-worker',
  extraEnv: Record<string, string> = {}
): Promise<RecoverResult> {
  const dir = createWorkDir('recover')
  const recoverer = spawnWorker({ dir, name: 'recover', mode: 'recover', workerId, extraEnv })
  await waitForReady([recoverer])
  triggerGo([recoverer])
  const recovery = await waitForResult<RecoverResult>(recoverer)
  await recoverer.exited
  return recovery
}

async function recoverConcurrently(workerIds: string[]): Promise<RecoverResult[]> {
  const dir = createWorkDir('recover-concurrent')
  const workers = workerIds.map((workerId, index) => spawnWorker({
    dir,
    name: `recover-${index}`,
    mode: 'recover',
    workerId,
    extraEnv: { SUBX_CHILD_LEAVE_PAUSED: '1' }
  }))
  await waitForReady(workers)
  triggerGo(workers)
  const results = await Promise.all(workers.map((worker) => waitForResult<RecoverResult>(worker)))
  await Promise.all(workers.map((worker) => worker.exited))
  return results
}

async function claimNothing(prefix: string): Promise<ClaimResult> {
  const dir = createWorkDir(prefix)
  const claimant = spawnWorker({
    dir,
    name: 'claim',
    mode: 'claim',
    workerId: `${prefix}-worker`
  })
  await waitForReady([claimant])
  triggerGo([claimant])
  const result = await waitForResult<ClaimResult>(claimant)
  await claimant.exited
  return result
}

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), 'subx-task-queue-process-'))
  dbPath = join(tempRoot, 'queue.db')
  process.env.DB_PATH = dbPath
  db = (await import('../../server/utils/db')).useDb()
})

afterEach(async () => {
  const exits = Array.from(active).map((child) => new Promise<void>((resolve) => {
    child.once('exit', () => resolve())
    child.kill('SIGKILL')
  }))
  await Promise.all(exits)
  active.clear()

  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  try {
    db?.prepare('DELETE FROM task_jobs').run()
    db?.prepare('DELETE FROM tasks').run()
    db?.prepare('DELETE FROM config WHERE key = ?').run('concurrency')
    db?.prepare('UPDATE queue_control SET paused = 0').run()
  } catch { /* ignore cleanup failure */ }
})

afterAll(() => {
  try { db?.close?.() } catch { /* ignore close failure */ }
  rmSync(tempRoot, { recursive: true, force: true })
})

describe('TaskQueue claim/recovery across OS processes', () => {
  it('lets exactly one child process claim the same queued job', async () => {
    seedQueuedJob('proc-race')
    const workerCount = 5

    const { workers, settled } = await raceClaims(workerCount, 'proc-race')
    const winners = settled.filter((result) => result.claimed === true)
    expect(winners).toHaveLength(1)
    expect(settled.filter((result) => result.claimed === false)).toHaveLength(workerCount - 1)

    const winner = winners[0]
    const job = getJob('proc-race')
    expect(job).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: winner.workerId,
      wait_started_at: null
    })
    expect(job.locked_at).toBeTruthy()
    expect(job.heartbeat_at).toBeTruthy()
    expect(job.claimed_at).toBeTruthy()

    stopGroup(workers)
    await Promise.all(workers.map((worker) => worker.exited))
    expect(getJob('proc-race').attempts).toBe(1)
  }, TEST_TIMEOUT_MS)

  it('recovers and reclaims a job after its owner exits without releasing it', async () => {
    seedQueuedJob('proc-recover', { taskStatus: 'translating' })

    const crashDir = createWorkDir('crashed-owner')
    const crashed = spawnWorker({
      dir: crashDir,
      name: 'crashed',
      mode: 'claim',
      extraEnv: { SUBX_CHILD_EXIT_AFTER_CLAIM: '1' }
    })
    await waitForReady([crashed])
    triggerGo([crashed])

    const crashResult = await waitForResult<ClaimResult>(crashed)
    expect(crashResult.claimed).toBe(true)
    await crashed.exited

    const crashedPid = crashResult.pid
    expect(crashResult.workerId).toBe(String(crashedPid))
    const afterCrash = getJob('proc-recover')
    expect(afterCrash).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: String(crashedPid)
    })
    expect(isProcessAlive(crashedPid)).toBe(false)

    const recoverDir = createWorkDir('recover')
    const recoverer = spawnWorker({
      dir: recoverDir,
      name: 'recover',
      mode: 'recover',
      workerId: 'fresh-worker'
    })
    await waitForReady([recoverer])
    triggerGo([recoverer])

    const recovery = await waitForResult<RecoverResult>(recoverer)
    await recoverer.exited

    const recoveredJob = recovery.jobs?.find((job) => job.task_id === 'proc-recover')
    expect(recoveredJob).toMatchObject({
      status: 'queued',
      attempts: 1,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null,
      wait_started_at: expect.any(String)
    })
    const recoveredTask = recovery.tasks?.find((task) => task.task_id === 'proc-recover')
    expect(recoveredTask).toMatchObject({
      status: 'translating',
      attempt_started_at: null
    })
    expect(getJob('proc-recover')).toMatchObject({
      status: 'queued',
      attempts: 1,
      locked_by: null
    })

    const claimDir = createWorkDir('reclaim')
    const fresh = spawnWorker({
      dir: claimDir,
      name: 'fresh',
      mode: 'claim',
      workerId: 'fresh-worker'
    })
    await waitForReady([fresh])
    triggerGo([fresh])

    expect(await waitForResult<ClaimResult>(fresh)).toMatchObject({
      claimed: true,
      taskId: 'proc-recover',
      workerId: 'fresh-worker'
    })

    const finalJob = getJob('proc-recover')
    expect(finalJob).toMatchObject({
      status: 'running',
      attempts: 2,
      locked_by: 'fresh-worker'
    })
    expect(finalJob.heartbeat_at).toBeTruthy()
    expect(finalJob.claimed_at).toBeTruthy()
    const task = getTask('proc-recover')
    expect(task.status).toBe('translating')
    expect(task.attempt_started_at).toBeTruthy()

    stopGroup([fresh])
    await fresh.exited
  }, TEST_TIMEOUT_MS)

  it('increments attempts only once per successful claim', async () => {
    seedQueuedJob('proc-attempts')

    const { workers, settled } = await raceClaims(4, 'proc-attempts')
    const claimedCount = settled.filter((result) => result.claimed === true).length
    expect(claimedCount).toBe(1)

    const afterRace = getJob('proc-attempts')
    expect(afterRace.status).toBe('running')
    expect(afterRace.attempts).toBe(claimedCount)
    expect(afterRace.attempts).toBe(1)

    const lateDir = createWorkDir('proc-late')
    const lateWorkers = Array.from({ length: 3 }, (_, index) => spawnWorker({
      dir: lateDir,
      name: `late-${index}`,
      mode: 'claim',
      workerId: `proc-late-worker-${index}`
    }))
    await waitForReady(lateWorkers)
    triggerGo(lateWorkers)
    const lateSettled = await Promise.all(
      lateWorkers.map((worker) => waitForResult<ClaimResult>(worker))
    )

    expect(lateSettled.every((result) => result.claimed === false)).toBe(true)
    const afterLateAttempts = getJob('proc-attempts')
    expect(afterLateAttempts).toMatchObject({ status: 'running', attempts: 1 })
    expect(afterLateAttempts.attempts).toBe(claimedCount)

    stopGroup(workers)
    await Promise.all([...workers, ...lateWorkers].map((worker) => worker.exited))
    expect(getJob('proc-attempts').attempts).toBe(1)
  }, TEST_TIMEOUT_MS)

  it('recovers paused or pause-requested running jobs as paused without requeueing', async () => {
    seedRunningJob('proc-pause-status', { taskStatus: 'paused' })
    seedRunningJob('proc-pause-request', {
      taskStatus: 'translating',
      pauseRequestedAt: new Date().toISOString()
    })

    const recovery = await recoverInChild()
    for (const taskId of ['proc-pause-status', 'proc-pause-request']) {
      expect(recovery.jobs?.find((job) => job.task_id === taskId)).toMatchObject({
        status: 'paused',
        attempts: 1,
        locked_by: null,
        locked_at: null,
        heartbeat_at: null,
        wait_started_at: null
      })
      expect(recovery.tasks?.find((task) => task.task_id === taskId)).toMatchObject({
        status: 'paused',
        attempt_started_at: null
      })
      expect(getJob(taskId)).toMatchObject({ status: 'paused', locked_by: null })
      expect(getTask(taskId)).toMatchObject({ status: 'paused', attempt_started_at: null })
    }

    const pauseRequest = db.prepare(
      'SELECT pause_requested_at FROM tasks WHERE task_id = ?'
    ).get('proc-pause-request') as { pause_requested_at: string | null }
    expect(pauseRequest.pause_requested_at).toBeNull()
    expect(recovery.jobs?.filter((job) => job.status === 'queued')).toHaveLength(0)

    const claim = await claimNothing('proc-pause-noclaim')
    expect(claim.claimed).toBe(false)
    expect(getJob('proc-pause-status').status).toBe('paused')
    expect(getJob('proc-pause-request').status).toBe('paused')
  }, TEST_TIMEOUT_MS)

  it('does not resurrect running jobs whose task is already terminal', async () => {
    const cases = [
      { taskId: 'proc-terminal-cancelled', taskStatus: 'cancelled', jobStatus: 'cancelled' },
      { taskId: 'proc-terminal-done', taskStatus: 'done', jobStatus: 'done' },
      { taskId: 'proc-terminal-review', taskStatus: 'review', jobStatus: 'done' },
      { taskId: 'proc-terminal-error', taskStatus: 'error', jobStatus: 'error' }
    ]
    for (const entry of cases) seedRunningJob(entry.taskId, { taskStatus: entry.taskStatus })

    const recovery = await recoverInChild()
    for (const entry of cases) {
      expect(recovery.jobs?.find((job) => job.task_id === entry.taskId)).toMatchObject({
        status: entry.jobStatus,
        attempts: 1,
        locked_by: null,
        locked_at: null,
        heartbeat_at: null,
        wait_started_at: null
      })
      expect(recovery.tasks?.find((task) => task.task_id === entry.taskId)).toMatchObject({
        status: entry.taskStatus,
        attempt_started_at: null
      })
      expect(getJob(entry.taskId).status).toBe(entry.jobStatus)
      expect(getTask(entry.taskId).status).toBe(entry.taskStatus)
    }

    expect(recovery.jobs?.filter((job) => job.status === 'queued')).toHaveLength(0)
    const claim = await claimNothing('proc-terminal-noclaim')
    expect(claim.claimed).toBe(false)
    for (const entry of cases) {
      expect(getJob(entry.taskId).status).toBe(entry.jobStatus)
    }
  }, TEST_TIMEOUT_MS)

  it('fails a recovered job whose attempts are exhausted instead of queueing it', async () => {
    seedRunningJob('proc-exhausted', { taskStatus: 'translating', attempts: 3, maxAttempts: 3 })

    const recovery = await recoverInChild()
    const recoveredJob = recovery.jobs?.find((job) => job.task_id === 'proc-exhausted')
    expect(recoveredJob).toMatchObject({
      status: 'error',
      attempts: 3,
      max_attempts: 3,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null,
      wait_started_at: null
    })
    expect(recoveredJob?.last_error).toContain('重试次数已耗尽')
    expect(recovery.tasks?.find((task) => task.task_id === 'proc-exhausted')).toMatchObject({
      status: 'error',
      attempt_started_at: null
    })

    expect(getJob('proc-exhausted')).toMatchObject({
      status: 'error',
      attempts: 3,
      locked_by: null
    })
    expect(getJob('proc-exhausted').last_error).toContain('重试次数已耗尽')
    expect(getTask('proc-exhausted').status).toBe('error')
    const taskRow = db.prepare('SELECT error FROM tasks WHERE task_id = ?').get('proc-exhausted') as { error: string | null }
    expect(taskRow.error).toContain('重试次数已耗尽')

    const claim = await claimNothing('proc-exhausted-noclaim')
    expect(claim.claimed).toBe(false)
    expect(getJob('proc-exhausted').status).toBe('error')
  }, TEST_TIMEOUT_MS)

  it('leaves a live owner with a fresh heartbeat alone, then recovers once that heartbeat goes stale', async () => {
    seedQueuedJob('proc-live', { taskStatus: 'translating' })

    const dir = createWorkDir('live-owner')
    const owner = spawnWorker({ dir, name: 'owner', mode: 'claim' })
    await waitForReady([owner])
    triggerGo([owner])

    const claimed = await waitForResult<ClaimResult>(owner)
    expect(claimed.claimed).toBe(true)
    expect(claimed.workerId).toBe(String(claimed.pid))
    expect(isProcessAlive(claimed.pid)).toBe(true)
    expect(getJob('proc-live')).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: String(claimed.pid)
    })

    const freshRecovery = await recoverInChild('fresh-recoverer')
    expect(freshRecovery.jobs?.find((job) => job.task_id === 'proc-live')).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: String(claimed.pid)
    })
    expect(freshRecovery.tasks?.find((task) => task.task_id === 'proc-live')).toMatchObject({
      status: 'translating',
      attempt_started_at: expect.any(String)
    })
    expect(getJob('proc-live')).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: String(claimed.pid)
    })

    makeHeartbeatStale('proc-live')
    const staleRecovery = await recoverInChild('stale-heartbeat-recoverer')
    expect(staleRecovery.jobs?.find((job) => job.task_id === 'proc-live')).toMatchObject({
      status: 'queued',
      attempts: 1,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null,
      wait_started_at: expect.any(String)
    })
    expect(staleRecovery.tasks?.find((task) => task.task_id === 'proc-live')).toMatchObject({
      status: 'translating',
      attempt_started_at: null
    })
    expect(isProcessAlive(claimed.pid)).toBe(true)
    expect(getJob('proc-live')).toMatchObject({
      status: 'queued',
      attempts: 1,
      locked_by: null
    })

    stopGroup([owner])
    await owner.exited
  }, TEST_TIMEOUT_MS)

  it('exhausts a max-attempts-1 job after an interrupted claim and requeues one still below max', async () => {
    seedQueuedJob('proc-attempts-max-one', { taskStatus: 'translating', maxAttempts: 1 })
    seedQueuedJob('proc-attempts-below-max', { taskStatus: 'translating', maxAttempts: 3 })

    const dir = createWorkDir('attempts-crash')
    const crashers = ['crash-a', 'crash-b'].map((name) => spawnWorker({
      dir,
      name,
      mode: 'claim',
      extraEnv: { SUBX_CHILD_EXIT_AFTER_CLAIM: '1' }
    }))
    await waitForReady(crashers)
    triggerGo(crashers)
    const claimResults = await Promise.all(
      crashers.map((worker) => waitForResult<ClaimResult>(worker))
    )
    await Promise.all(crashers.map((worker) => worker.exited))

    expect(
      claimResults.filter((result) => result.claimed).map((result) => result.taskId).sort()
    ).toEqual(['proc-attempts-below-max', 'proc-attempts-max-one'])
    expect(getJob('proc-attempts-max-one')).toMatchObject({
      status: 'running',
      attempts: 1,
      max_attempts: 1
    })
    expect(getJob('proc-attempts-below-max')).toMatchObject({
      status: 'running',
      attempts: 1,
      max_attempts: 3
    })

    const recovery = await recoverInChild('attempts-recoverer')
    const exhaustedJob = recovery.jobs?.find((job) => job.task_id === 'proc-attempts-max-one')
    expect(exhaustedJob).toMatchObject({
      status: 'error',
      attempts: 1,
      max_attempts: 1,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null,
      wait_started_at: null
    })
    expect(exhaustedJob?.last_error).toContain('重试次数已耗尽')
    expect(recovery.tasks?.find((task) => task.task_id === 'proc-attempts-max-one')).toMatchObject({
      status: 'error',
      attempt_started_at: null
    })

    const requeuedJob = recovery.jobs?.find((job) => job.task_id === 'proc-attempts-below-max')
    expect(requeuedJob).toMatchObject({
      status: 'queued',
      attempts: 1,
      max_attempts: 3,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null,
      wait_started_at: expect.any(String)
    })
    expect(recovery.tasks?.find((task) => task.task_id === 'proc-attempts-below-max')).toMatchObject({
      status: 'translating',
      attempt_started_at: null
    })

    expect(getJob('proc-attempts-max-one')).toMatchObject({ status: 'error', attempts: 1 })
    expect(getJob('proc-attempts-below-max')).toMatchObject({
      status: 'queued',
      attempts: 1,
      locked_by: null
    })
    expect(getJob('proc-attempts-below-max').wait_started_at).toBeTruthy()
  }, TEST_TIMEOUT_MS)

  it('does not duplicate requeue or inflate attempts when two processes recover the same stale job', async () => {
    seedRunningJob('proc-concurrent-recover', {
      taskStatus: 'translating',
      attempts: 1,
      maxAttempts: 3
    })
    makeHeartbeatStale('proc-concurrent-recover')

    const recoveryResults = await recoverConcurrently([
      'concurrent-recoverer-a',
      'concurrent-recoverer-b'
    ])
    expect(recoveryResults).toHaveLength(2)
    for (const recovery of recoveryResults) {
      expect(recovery.jobs?.find((job) => job.task_id === 'proc-concurrent-recover')).toMatchObject({
        status: 'queued',
        attempts: 1,
        max_attempts: 3,
        locked_by: null,
        locked_at: null,
        heartbeat_at: null,
        wait_started_at: expect.any(String)
      })
      expect(recovery.tasks?.find((task) => task.task_id === 'proc-concurrent-recover')).toMatchObject({
        status: 'translating',
        attempt_started_at: null
      })
    }

    const finalJob = getJob('proc-concurrent-recover')
    expect(finalJob).toMatchObject({
      status: 'queued',
      attempts: 1,
      max_attempts: 3,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null
    })
    expect(finalJob.wait_started_at).toBeTruthy()
    const rowCount = db.prepare(
      'SELECT COUNT(*) AS count FROM task_jobs WHERE task_id = ?'
    ).get('proc-concurrent-recover') as { count: number }
    expect(rowCount.count).toBe(1)
  }, TEST_TIMEOUT_MS)

  it('ignores a running job whose joined task row is missing without crashing or resurrecting it', async () => {
    seedRunningJob('proc-orphan-job', { taskStatus: 'translating', includeTask: false })
    seedRunningJob('proc-orphan-neighbor', { taskStatus: 'translating', attempts: 1 })
    makeHeartbeatStale('proc-orphan-neighbor')

    const recovery = await recoverInChild('orphan-recoverer')
    expect(recovery.error).toBeUndefined()

    expect(recovery.jobs?.find((job) => job.task_id === 'proc-orphan-job')).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: String(DEAD_PID),
      locked_at: expect.any(String)
    })
    expect(recovery.tasks?.find((task) => task.task_id === 'proc-orphan-job')).toBeUndefined()
    expect(getJob('proc-orphan-job')).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: String(DEAD_PID)
    })
    const orphanTask = db.prepare('SELECT 1 AS found FROM tasks WHERE task_id = ?').get('proc-orphan-job')
    expect(orphanTask).toBeUndefined()

    expect(getJob('proc-orphan-neighbor').status).toBe('queued')

    const orphanQueueRow = getJob('proc-orphan-job')
    expect(orphanQueueRow.status).toBe('running')
    expect(orphanQueueRow.locked_by).toBe(String(DEAD_PID))
  }, TEST_TIMEOUT_MS)

  it('falls back safely when heartbeat or locked_at timestamps are malformed', async () => {
    seedRunningJob('proc-bad-lockat-fresh-heartbeat', {
      taskStatus: 'translating',
      lockedBy: 'unknown-owner',
      lockedAt: 'not-a-timestamp',
      heartbeatAt: new Date().toISOString()
    })
    seedRunningJob('proc-bad-heartbeat', {
      taskStatus: 'translating',
      lockedBy: 'unknown-owner',
      lockedAt: new Date().toISOString(),
      heartbeatAt: 'not-a-timestamp'
    })
    seedRunningJob('proc-bad-both', {
      taskStatus: 'translating',
      lockedBy: 'unknown-owner',
      lockedAt: 'garbage',
      heartbeatAt: 'garbage'
    })

    const recovery = await recoverInChild('malformed-recoverer')
    expect(recovery.error).toBeUndefined()

    expect(recovery.jobs?.find((job) => job.task_id === 'proc-bad-lockat-fresh-heartbeat')).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: 'unknown-owner'
    })
    expect(getJob('proc-bad-lockat-fresh-heartbeat').status).toBe('running')

    for (const taskId of ['proc-bad-heartbeat', 'proc-bad-both']) {
      expect(recovery.jobs?.find((job) => job.task_id === taskId)).toMatchObject({
        status: 'queued',
        attempts: 1,
        locked_by: null,
        locked_at: null,
        heartbeat_at: null,
        wait_started_at: expect.any(String)
      })
      expect(recovery.tasks?.find((task) => task.task_id === taskId)).toMatchObject({
        status: 'translating',
        attempt_started_at: null
      })
      expect(getJob(taskId)).toMatchObject({ status: 'queued', locked_by: null })
    }
  }, TEST_TIMEOUT_MS)

  it('leaves a fresh non-numeric worker id running and recovers it once its heartbeat is stale', async () => {
    const customWorkerId = 'custom-worker-7'
    seedRunningJob('proc-nonpid-fresh', {
      taskStatus: 'translating',
      lockedBy: customWorkerId,
      heartbeatAt: new Date().toISOString()
    })
    seedRunningJob('proc-nonpid-stale', {
      taskStatus: 'translating',
      lockedBy: customWorkerId,
      heartbeatAt: new Date(Date.now() - 10 * 60 * 1000).toISOString()
    })

    const recovery = await recoverInChild('nonpid-recoverer')
    expect(recovery.jobs?.find((job) => job.task_id === 'proc-nonpid-fresh')).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: customWorkerId
    })
    expect(getJob('proc-nonpid-fresh')).toMatchObject({
      status: 'running',
      locked_by: customWorkerId
    })

    expect(recovery.jobs?.find((job) => job.task_id === 'proc-nonpid-stale')).toMatchObject({
      status: 'queued',
      attempts: 1,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null,
      wait_started_at: expect.any(String)
    })
    expect(recovery.tasks?.find((task) => task.task_id === 'proc-nonpid-stale')).toMatchObject({
      status: 'translating',
      attempt_started_at: null
    })
    expect(getJob('proc-nonpid-stale')).toMatchObject({ status: 'queued', locked_by: null })
  }, TEST_TIMEOUT_MS)

  it('fails a running job whose attempts exceed max_attempts during recovery', async () => {
    seedRunningJob('proc-over-max', {
      taskStatus: 'translating',
      attempts: 5,
      maxAttempts: 3
    })

    const recovery = await recoverInChild('over-max-recoverer')
    const recoveredJob = recovery.jobs?.find((job) => job.task_id === 'proc-over-max')
    expect(recoveredJob).toMatchObject({
      status: 'error',
      attempts: 5,
      max_attempts: 3,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null,
      wait_started_at: null
    })
    expect(recoveredJob?.last_error).toContain('重试次数已耗尽')
    expect(recovery.tasks?.find((task) => task.task_id === 'proc-over-max')).toMatchObject({
      status: 'error',
      attempt_started_at: null
    })

    expect(getJob('proc-over-max')).toMatchObject({
      status: 'error',
      attempts: 5,
      max_attempts: 3,
      locked_by: null
    })
    expect(getTask('proc-over-max').status).toBe('error')

    const claim = await claimNothing('proc-over-max-noclaim')
    expect(claim.claimed).toBe(false)
    expect(getJob('proc-over-max').status).toBe('error')
  }, TEST_TIMEOUT_MS)

  it('respects SUBX_WORKER_STALE_SECONDS when deciding whether a heartbeat is fresh', async () => {
    seedRunningJob('proc-boundary-fresh', { taskStatus: 'translating', lockedBy: 'boundary-owner' })
    seedRunningJob('proc-boundary-stale', { taskStatus: 'translating', lockedBy: 'boundary-owner' })
    makeHeartbeatOld('proc-boundary-fresh', 180)
    makeHeartbeatOld('proc-boundary-stale', 600)

    const recovery = await recoverInChild('boundary-recoverer', {
      SUBX_WORKER_STALE_SECONDS: '300'
    })
    expect(recovery.jobs?.find((job) => job.task_id === 'proc-boundary-fresh')).toMatchObject({
      status: 'running',
      attempts: 1,
      locked_by: 'boundary-owner'
    })
    expect(getJob('proc-boundary-fresh').status).toBe('running')

    expect(recovery.jobs?.find((job) => job.task_id === 'proc-boundary-stale')).toMatchObject({
      status: 'queued',
      attempts: 1,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null,
      wait_started_at: expect.any(String)
    })
    expect(recovery.tasks?.find((task) => task.task_id === 'proc-boundary-stale')).toMatchObject({
      status: 'translating',
      attempt_started_at: null
    })
    expect(getJob('proc-boundary-stale')).toMatchObject({ status: 'queued', locked_by: null })
  }, TEST_TIMEOUT_MS)

  it('keeps one consistent row when two processes recover a malformed heartbeat concurrently', async () => {
    seedRunningJob('proc-concurrent-malformed', {
      taskStatus: 'translating',
      attempts: 1,
      maxAttempts: 3,
      heartbeatAt: 'malformed-heartbeat'
    })

    const recoveryResults = await recoverConcurrently([
      'malformed-recoverer-a',
      'malformed-recoverer-b'
    ])
    expect(recoveryResults).toHaveLength(2)
    for (const recovery of recoveryResults) {
      expect(recovery.jobs?.find((job) => job.task_id === 'proc-concurrent-malformed')).toMatchObject({
        status: 'queued',
        attempts: 1,
        max_attempts: 3,
        locked_by: null,
        locked_at: null,
        heartbeat_at: null,
        wait_started_at: expect.any(String)
      })
      expect(recovery.tasks?.find((task) => task.task_id === 'proc-concurrent-malformed')).toMatchObject({
        status: 'translating',
        attempt_started_at: null
      })
    }

    expect(getJob('proc-concurrent-malformed')).toMatchObject({
      status: 'queued',
      attempts: 1,
      max_attempts: 3,
      locked_by: null,
      locked_at: null,
      heartbeat_at: null
    })
    const rowCount = db.prepare(
      'SELECT COUNT(*) AS count FROM task_jobs WHERE task_id = ?'
    ).get('proc-concurrent-malformed') as { count: number }
    expect(rowCount.count).toBe(1)
  }, TEST_TIMEOUT_MS)

  it('processes two recovered jobs serially when concurrency is 1', async () => {
    seedRunningJob('proc-serial-a', { taskStatus: 'translating', sortOrder: 1 })
    seedRunningJob('proc-serial-b', { taskStatus: 'translating', sortOrder: 2 })

    const recovery = await recoverInChild('serial-recoverer')
    expect(
      recovery.jobs
        ?.filter((job) => job.status === 'queued')
        .map((job) => job.task_id)
    ).toEqual(['proc-serial-a', 'proc-serial-b'])

    db.prepare(`
      INSERT INTO config (key, value) VALUES ('concurrency', '1')
      ON CONFLICT(key) DO UPDATE SET value = '1'
    `).run()

    const dir = createWorkDir('serial-drain')
    const gateDir = join(dir, 'gates')
    mkdirSync(gateDir)
    const drain = spawnWorker({
      dir,
      name: 'drain',
      mode: 'drain',
      workerId: 'serial-worker',
      extraEnv: { SUBX_CHILD_GATE_DIR: gateDir, SUBX_CHILD_EXPECTED: '2' }
    })
    await waitForReady([drain])
    triggerGo([drain])

    await waitForFile(join(gateDir, 'proc-serial-a.start'))
    expect(existsSync(join(gateDir, 'proc-serial-b.start'))).toBe(false)
    const firstStart = Number(readFileSync(join(gateDir, 'proc-serial-a.start'), 'utf-8'))

    writeFileSync(join(gateDir, 'proc-serial-a.release'), 'go')
    await waitForFile(join(gateDir, 'proc-serial-a.end'))
    const firstEnd = Number(readFileSync(join(gateDir, 'proc-serial-a.end'), 'utf-8'))

    await waitForFile(join(gateDir, 'proc-serial-b.start'))
    const secondStart = Number(readFileSync(join(gateDir, 'proc-serial-b.start'), 'utf-8'))
    expect(secondStart).toBeGreaterThanOrEqual(firstStart)
    expect(secondStart).toBeGreaterThanOrEqual(firstEnd)

    writeFileSync(join(gateDir, 'proc-serial-b.release'), 'go')
    await waitForFile(join(gateDir, 'proc-serial-b.end'))

    const result = await waitForResult<{
      spans?: Array<{ taskId: string, startAt: number, endAt: number, pid: number }>
      processed?: number
    }>(drain)
    await drain.exited

    expect(result.processed).toBe(2)
    expect(result.spans?.map((span) => span.taskId)).toEqual(['proc-serial-a', 'proc-serial-b'])
    expect(result.spans?.[1].startAt).toBeGreaterThanOrEqual(result.spans?.[0].endAt as number)
    expect(getJob('proc-serial-a')).toMatchObject({ status: 'done', attempts: 2 })
    expect(getJob('proc-serial-b')).toMatchObject({ status: 'done', attempts: 2 })
  }, TEST_TIMEOUT_MS)

  it('processes exactly two recovered jobs in parallel when concurrency is 2', async () => {
    seedRunningJob('proc-parallel-a', { taskStatus: 'translating', sortOrder: 1 })
    seedRunningJob('proc-parallel-b', { taskStatus: 'translating', sortOrder: 2 })
    makeHeartbeatStale('proc-parallel-a')
    makeHeartbeatStale('proc-parallel-b')

    const recovery = await recoverInChild('parallel-recoverer')
    const queuedJobs = recovery.jobs?.filter((job) => job.status === 'queued') || []
    expect(queuedJobs.map((job) => job.task_id)).toEqual(['proc-parallel-a', 'proc-parallel-b'])
    expect(queuedJobs).toHaveLength(2)

    db.prepare(`
      INSERT INTO config (key, value) VALUES ('concurrency', '2')
      ON CONFLICT(key) DO UPDATE SET value = '2'
    `).run()

    const dir = createWorkDir('parallel-drain')
    const gateDir = join(dir, 'gates')
    mkdirSync(gateDir)
    const drain = spawnWorker({
      dir,
      name: 'drain',
      mode: 'drain',
      workerId: 'parallel-worker',
      extraEnv: { SUBX_CHILD_GATE_DIR: gateDir, SUBX_CHILD_EXPECTED: '2' }
    })
    await waitForReady([drain])
    triggerGo([drain])

    await Promise.all([
      waitForFile(join(gateDir, 'proc-parallel-a.start')),
      waitForFile(join(gateDir, 'proc-parallel-b.start'))
    ])
    expect(existsSync(join(gateDir, 'proc-parallel-a.start'))).toBe(true)
    expect(existsSync(join(gateDir, 'proc-parallel-b.start'))).toBe(true)

    writeFileSync(join(gateDir, 'proc-parallel-a.release'), 'go')
    writeFileSync(join(gateDir, 'proc-parallel-b.release'), 'go')
    await Promise.all([
      waitForFile(join(gateDir, 'proc-parallel-a.end')),
      waitForFile(join(gateDir, 'proc-parallel-b.end'))
    ])

    const result = await waitForResult<{
      spans?: Array<{ taskId: string, startAt: number, endAt: number, pid: number }>
      processed?: number
    }>(drain)
    await drain.exited

    expect(result.processed).toBe(2)
    expect(result.spans).toHaveLength(2)
    expect(new Set(result.spans?.map((span) => span.taskId))).toEqual(
      new Set(['proc-parallel-a', 'proc-parallel-b'])
    )
    expect(getJob('proc-parallel-a')).toMatchObject({ status: 'done', attempts: 2 })
    expect(getJob('proc-parallel-b')).toMatchObject({ status: 'done', attempts: 2 })
  }, TEST_TIMEOUT_MS)
})
