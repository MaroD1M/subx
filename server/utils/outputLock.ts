import { closeSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'fs'
import { dirname } from 'path'

const LOCK_SUFFIX = '.subx-output.lock'
const STALE_MS = 6 * 60 * 60 * 1000

function openLockFile(lockPath: string): number {
  mkdirSync(dirname(lockPath), { recursive: true })
  return openSync(lockPath, 'wx')
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error: any) {
    return error?.code === 'EPERM'
  }
}

function readLockOwnerAlive(lockPath: string): boolean | null {
  try {
    const content = JSON.parse(readFileSync(lockPath, 'utf-8'))
    const pid = Number(content?.pid)
    if (Number.isInteger(pid) && pid > 0) return isProcessAlive(pid)
  } catch { /* unreadable lock */ }
  return null
}

export function acquireOutputLocks(paths: string[]): () => void {
  const unique = Array.from(new Set(paths.filter(Boolean))).sort()
  const acquired: string[] = []
  try {
    for (const target of unique) {
      const lockPath = `${target}${LOCK_SUFFIX}`
      try {
        const fd = openLockFile(lockPath)
        try {
          writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now(), target }))
        } finally {
          closeSync(fd)
        }
        acquired.push(lockPath)
      } catch (error: any) {
        if (error?.code !== 'EEXIST') throw error
        const ownerAlive = readLockOwnerAlive(lockPath)
        let stale = ownerAlive === false
        if (!stale) {
          try {
            stale = Date.now() - statSync(lockPath).mtimeMs > STALE_MS
          } catch {
            stale = false
          }
        }
        if (!stale) {
          throw new Error(`输出文件正在被其他任务写入：${target}`)
        }
        try { unlinkSync(lockPath) } catch { /* ignore stale lock cleanup failure */ }
        const fd = openLockFile(lockPath)
        try {
          writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now(), target }))
        } finally {
          closeSync(fd)
        }
        acquired.push(lockPath)
      }
    }
  } catch (error) {
    for (const lockPath of acquired) {
      try { unlinkSync(lockPath) } catch { /* ignore cleanup failure */ }
    }
    throw error
  }

  return () => {
    for (const lockPath of acquired) {
      try {
        const content = JSON.parse(readFileSync(lockPath, 'utf-8'))
        if (Number(content?.pid) && Number(content.pid) !== process.pid) continue
      } catch { /* remove unreadable lock */ }
      try { unlinkSync(lockPath) } catch { /* ignore cleanup failure */ }
    }
  }
}
