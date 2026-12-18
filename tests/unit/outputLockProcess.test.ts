import { fork, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { acquireOutputLocks } from '../../server/utils/outputLock'

const helperPath = fileURLToPath(new URL('./helpers/outputLockChild.mjs', import.meta.url))
const dirs: string[] = []
const active = new Set<ChildProcess>()

interface WorkerMessage {
  type: string
  ok?: boolean
  message?: string
}

interface ChildHandle {
  child: ChildProcess
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>
  wait: (type: string, timeoutMs?: number) => Promise<WorkerMessage>
}

function spawnWorker(args: string[]): ChildHandle {
  const child = fork(helperPath, args, { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
  active.add(child)

  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once('exit', (code, signal) => {
      active.delete(child)
      resolve({ code, signal })
    })
  })

  const queued: WorkerMessage[] = []
  const waiters: Array<{
    type: string
    resolve: (message: WorkerMessage) => void
    reject: (error: Error) => void
    timer: NodeJS.Timeout
  }> = []

  child.on('message', (message: WorkerMessage) => {
    const index = waiters.findIndex((waiter) => waiter.type === message?.type)
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1)
      clearTimeout(waiter.timer)
      waiter.resolve(message)
      return
    }
    queued.push(message)
  })

  child.once('exit', () => {
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error(`child exited before sending ${waiter.type}`))
    }
  })

  function wait(type: string, timeoutMs = 5000): Promise<WorkerMessage> {
    const index = queued.findIndex((message) => message?.type === type)
    if (index >= 0) return Promise.resolve(queued.splice(index, 1)[0])

    return new Promise((resolve, reject) => {
      const waiter = {
        type,
        resolve,
        reject,
        timer: undefined as unknown as NodeJS.Timeout
      }
      waiter.timer = setTimeout(() => {
        const pending = waiters.indexOf(waiter)
        if (pending >= 0) waiters.splice(pending, 1)
        reject(new Error(`timed out waiting for ${type}`))
      }, timeoutMs)
      waiters.push(waiter)
    })
  }

  return { child, exited, wait }
}

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'subx-lock-process-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  const exits = Array.from(active).map((child) => new Promise<void>((resolve) => {
    child.once('exit', () => resolve())
    child.kill('SIGKILL')
  }))
  await Promise.all(exits)
  active.clear()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('acquireOutputLocks across processes', () => {
  it('blocks the parent while a child process holds the lock', async () => {
    const dir = makeDir()
    const output = join(dir, 'Held.srt')
    const worker = spawnWorker(['hold', output])

    await worker.wait('acquired')
    expect(() => acquireOutputLocks([output])).toThrow('正在被其他任务写入')

    worker.child.send('release')
    await worker.exited

    const release = acquireOutputLocks([output])
    release()
    expect(existsSync(`${output}.subx-output.lock`)).toBe(false)
  })

  it('acquires the stale lock after the child exits without releasing', async () => {
    const dir = makeDir()
    const output = join(dir, 'Orphan.srt')
    const worker = spawnWorker(['acquire-exit', output])

    await worker.wait('acquired')
    await worker.exited

    const lockPath = `${output}.subx-output.lock`
    expect(existsSync(lockPath)).toBe(true)

    const release = acquireOutputLocks([output])
    expect(JSON.parse(readFileSync(lockPath, 'utf-8')).pid).toBe(process.pid)
    release()
    expect(existsSync(lockPath)).toBe(false)
  })

  it('replaces a fresh lock whose owner PID is dead', () => {
    const dir = makeDir()
    const output = join(dir, 'DeadOwner.srt')
    const lockPath = `${output}.subx-output.lock`
    writeFileSync(lockPath, JSON.stringify({ pid: 2_147_483_647, at: Date.now(), target: output }))

    const release = acquireOutputLocks([output])
    expect(JSON.parse(readFileSync(lockPath, 'utf-8')).pid).toBe(process.pid)
    release()
    expect(existsSync(lockPath)).toBe(false)
  })

  it('lets exactly one of several concurrent child processes acquire the lock', async () => {
    const dir = makeDir()
    const output = join(dir, 'Race.srt')
    const workers = Array.from({ length: 4 }, () => spawnWorker(['try-once', output]))

    await Promise.all(workers.map((worker) => worker.wait('ready')))
    const results = workers.map((worker) => worker.wait('result'))
    for (const worker of workers) worker.child.send('go')

    const settled = await Promise.all(results)
    expect(settled.filter((result) => result.ok === true)).toHaveLength(1)
    expect(settled.filter((result) => result.ok === false)).toHaveLength(workers.length - 1)

    const winnerIndex = settled.findIndex((result) => result.ok === true)
    workers[winnerIndex].child.send('release')
    await workers[winnerIndex].exited

    const release = acquireOutputLocks([output])
    release()
  })

  it('creates a missing output subdirectory safely while children race for the lock', async () => {
    const dir = makeDir()
    const output = join(dir, 'SubX', 'Race.srt')
    const workers = Array.from({ length: 4 }, () => spawnWorker(['try-once', output]))

    await Promise.all(workers.map((worker) => worker.wait('ready')))
    const results = workers.map((worker) => worker.wait('result'))
    for (const worker of workers) worker.child.send('go')

    const settled = await Promise.all(results)
    expect(settled.filter((result) => result.ok === true)).toHaveLength(1)
    expect(settled.filter((result) => result.ok === false)).toHaveLength(workers.length - 1)

    const winnerIndex = settled.findIndex((result) => result.ok === true)
    workers[winnerIndex].child.send('release')
    await workers[winnerIndex].exited

    expect(existsSync(join(dir, 'SubX'))).toBe(true)
    expect(existsSync(`${output}.subx-output.lock`)).toBe(false)
    const release = acquireOutputLocks([output])
    release()
  })
})
