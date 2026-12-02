import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

const race = vi.hoisted(() => ({
  armed: false,
  material: ''
}))

vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  return {
    ...actual,
    openSync: ((path: any, flags: any, mode?: any) => {
      if (flags === 'wx' && race.armed) {
        race.armed = false
        actual.writeFileSync(String(path), race.material, { encoding: 'utf-8', mode: 0o600 })
        const error = new Error('EEXIST') as NodeJS.ErrnoException
        error.code = 'EEXIST'
        throw error
      }
      return actual.openSync(path, flags, mode)
    }) as typeof actual.openSync
  }
})

const originalDbPath = process.env.DB_PATH
let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'subx-secret-atomic-'))
  process.env.DB_PATH = join(dir, 'subx.db')
  delete process.env.SUBX_SECRET_KEY
  race.armed = false
  race.material = ''
})

afterEach(async () => {
  const { resetSecretKeyCache } = await import('../secret')
  resetSecretKeyCache()
  if (originalDbPath === undefined) delete process.env.DB_PATH
  else process.env.DB_PATH = originalDbPath
  delete process.env.SUBX_SECRET_KEY
  rmSync(dir, { recursive: true, force: true })
})

describe('atomic .secret creation', () => {
  it('reads back the winning key when another process creates .secret first', async () => {
    const winner = 'a'.repeat(64)
    race.material = winner
    race.armed = true

    const { decryptSecret, encryptSecret, resetSecretKeyCache } = await import('../secret')
    resetSecretKeyCache()

    const encrypted = encryptSecret('race-value')

    expect(readFileSync(join(dir, '.secret'), 'utf-8').trim()).toBe(winner)
    expect(statSync(join(dir, '.secret')).mode & 0o777).toBe(0o600)

    resetSecretKeyCache()
    expect(decryptSecret(encrypted)).toBe('race-value')
  })

  it('reuses an existing non-empty .secret instead of generating a new key', async () => {
    const existing = 'b'.repeat(64)
    writeFileSync(join(dir, '.secret'), existing, { encoding: 'utf-8', mode: 0o600 })

    const { decryptSecret, encryptSecret, resetSecretKeyCache } = await import('../secret')
    resetSecretKeyCache()

    const encrypted = encryptSecret('existing-value')

    expect(readFileSync(join(dir, '.secret'), 'utf-8').trim()).toBe(existing)
    resetSecretKeyCache()
    expect(decryptSecret(encrypted)).toBe('existing-value')
  })
})
