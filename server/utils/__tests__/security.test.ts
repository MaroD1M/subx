import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, symlinkSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { decryptSecret, encryptSecret, resetSecretKeyCache } from '../secret'
import { resolveInsideRoot, resolvePathEntry } from '../pathSafety'

describe('secret encryption', () => {
  beforeEach(() => {
    process.env.SUBX_SECRET_KEY = 'unit-test-secret-key'
    resetSecretKeyCache()
  })

  afterEach(() => {
    delete process.env.SUBX_SECRET_KEY
    resetSecretKeyCache()
  })

  it('encrypts and decrypts API keys without storing plaintext', () => {
    const encrypted = encryptSecret('sk-test-123456')
    expect(encrypted.startsWith('enc:v1:')).toBe(true)
    expect(encrypted).not.toContain('sk-test-123456')
    expect(decryptSecret(encrypted)).toBe('sk-test-123456')
  })

  it('keeps legacy plaintext values readable', () => {
    expect(decryptSecret('legacy-key')).toBe('legacy-key')
  })
})

describe('secret key file handling', () => {
  const originalDbPath = process.env.DB_PATH
  let dir = ''

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'subx-secret-file-'))
    process.env.DB_PATH = join(dir, 'subx.db')
    delete process.env.SUBX_SECRET_KEY
    resetSecretKeyCache()
  })

  afterEach(() => {
    if (originalDbPath === undefined) delete process.env.DB_PATH
    else process.env.DB_PATH = originalDbPath
    delete process.env.SUBX_SECRET_KEY
    resetSecretKeyCache()
    rmSync(dir, { recursive: true, force: true })
  })

  it('regenerates an empty .secret file with 0600 permissions', () => {
    writeFileSync(join(dir, '.secret'), '')
    const encrypted = encryptSecret('secret-value')

    expect(decryptSecret(encrypted)).toBe('secret-value')
    const material = readFileSync(join(dir, '.secret'), 'utf-8').trim()
    expect(material).toMatch(/^[0-9a-f]{64}$/i)
    expect(statSync(join(dir, '.secret')).mode & 0o777).toBe(0o600)
  })

  it('throws a clear error when .secret cannot be read', () => {
    mkdirSync(join(dir, '.secret'))
    expect(() => encryptSecret('secret-value')).toThrow(/密钥文件/)
  })
})

describe('path safety', () => {
  it('blocks traversal and symlink escapes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'subx-path-'))
    const root = join(dir, 'root')
    const outside = join(dir, 'outside')
    const fs = await import('fs')
    fs.mkdirSync(root)
    fs.mkdirSync(outside)
    writeFileSync(join(root, 'inside.txt'), 'ok')
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    symlinkSync(outside, join(root, 'link'))

    await expect(resolveInsideRoot(root, 'inside.txt')).resolves.toContain('inside.txt')
    await expect(resolveInsideRoot(root, '../outside/secret.txt')).rejects.toMatchObject({ statusCode: 403 })
    await expect(resolveInsideRoot(root, 'link/secret.txt')).rejects.toMatchObject({ statusCode: 403 })
    await expect(resolvePathEntry(root, 'link')).resolves.toContain('link')

    rmSync(dir, { recursive: true, force: true })
  })
})
