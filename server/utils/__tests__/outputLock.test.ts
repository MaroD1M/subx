import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { acquireOutputLocks } from '../outputLock'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('acquireOutputLocks', () => {
  it('blocks concurrent writers for the same output path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subx-lock-'))
    dirs.push(dir)
    const output = join(dir, 'Movie.zh-CN.srt')
    const release = acquireOutputLocks([output])
    expect(() => acquireOutputLocks([output])).toThrow('正在被其他任务写入')
    release()
    const releaseAgain = acquireOutputLocks([output])
    releaseAgain()
  })

  it('replaces stale lock files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subx-lock-'))
    dirs.push(dir)
    const output = join(dir, 'Stale.srt')
    const lockPath = `${output}.subx-output.lock`
    writeFileSync(lockPath, JSON.stringify({ pid: 999999, at: 0, target: output }))
    const old = new Date(Date.now() - 7 * 60 * 60 * 1000)
    utimesSync(lockPath, old, old)

    const release = acquireOutputLocks([output])
    release()
  })

  it('replaces a fresh lock whose owner process is no longer alive', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subx-lock-'))
    dirs.push(dir)
    const output = join(dir, 'DeadOwner.srt')
    const lockPath = `${output}.subx-output.lock`
    writeFileSync(lockPath, JSON.stringify({ pid: 999999, at: Date.now(), target: output }))

    const release = acquireOutputLocks([output])
    release()
  })

  it('releases all acquired locks when one path fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subx-lock-'))
    dirs.push(dir)
    const first = join(dir, 'A.srt')
    const second = join(dir, 'B.srt')
    const blocker = acquireOutputLocks([second])
    expect(() => acquireOutputLocks([first, second])).toThrow()
    const release = acquireOutputLocks([first])
    release()
    blocker()
  })

  it('creates missing parent directories before acquiring locks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subx-lock-'))
    dirs.push(dir)
    const output = join(dir, 'Movie.srt')
    const variantDir = join(dir, 'SubX')
    const variant = join(variantDir, 'Movie.zh-CN.srt')

    const release = acquireOutputLocks([output, variant])
    expect(statSync(variantDir).isDirectory()).toBe(true)
    expect(JSON.parse(readFileSync(`${output}.subx-output.lock`, 'utf-8')).target).toBe(output)
    expect(JSON.parse(readFileSync(`${variant}.subx-output.lock`, 'utf-8')).target).toBe(variant)

    release()
    expect(existsSync(`${output}.subx-output.lock`)).toBe(false)
    expect(existsSync(`${variant}.subx-output.lock`)).toBe(false)
    expect(statSync(variantDir).isDirectory()).toBe(true)
  })

  it('replaces a stale lock inside a nested output directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subx-lock-'))
    dirs.push(dir)
    const variant = join(dir, 'SubX', 'Stale.srt')
    mkdirSync(dirname(variant), { recursive: true })
    const lockPath = `${variant}.subx-output.lock`
    writeFileSync(lockPath, JSON.stringify({ pid: 2_147_483_647, at: Date.now(), target: variant }))

    const release = acquireOutputLocks([variant])
    expect(JSON.parse(readFileSync(lockPath, 'utf-8')).pid).toBe(process.pid)
    release()
    expect(existsSync(lockPath)).toBe(false)
  })

  it('rolls back acquired locks when the lock directory cannot be created', () => {
    const dir = mkdtempSync(join(tmpdir(), 'subx-lock-'))
    dirs.push(dir)
    const output = join(dir, 'Movie.srt')
    const blockedDir = join(dir, 'SubX')
    writeFileSync(blockedDir, 'not a directory')
    const variant = join(blockedDir, 'Movie.zh-CN.srt')

    expect(() => acquireOutputLocks([output, variant])).toThrow()
    expect(existsSync(`${output}.subx-output.lock`)).toBe(false)
    expect(statSync(blockedDir).isFile()).toBe(true)

    const release = acquireOutputLocks([output])
    release()
  })
})
