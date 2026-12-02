import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

let workDir = ''
let ConfigService: typeof import('../config').ConfigService

beforeAll(async () => {
  workDir = mkdtempSync(join(tmpdir(), 'subx-config-'))
  process.env.DB_PATH = join(workDir, 'subx.db')
  process.env.SUBX_ALL_IN_ONE = 'true'
  process.env.ASR_INTERNAL_URL = 'http://127.0.0.1:8000'
  delete process.env.SUBX_KEEP_LEGACY_SIDECAR_URLS
  vi.resetModules()
  ConfigService = (await import('../config')).ConfigService
})

afterAll(() => {
  delete process.env.SUBX_ALL_IN_ONE
  delete process.env.ASR_INTERNAL_URL
  rmSync(workDir, { recursive: true, force: true })
})

describe('ConfigService local service migration', () => {
  it('migrates the legacy sidecar URL only once', async () => {
    await ConfigService.updateConfig('asrBaseUrl', 'http://subx-asr:8000')
    const migrated = await ConfigService.getConfig(true)
    expect(migrated.asrBaseUrl).toBe('http://127.0.0.1:8000')

    // 迁移后用户显式保存的 sidecar 地址必须保留，不能被再次改写。
    await ConfigService.updateConfig('asrBaseUrl', 'http://subx-asr:8000')
    const saved = await ConfigService.getConfig(true)
    expect(saved.asrBaseUrl).toBe('http://subx-asr:8000')
  })

  it('derives structured styles from legacy preset-only config', async () => {
    await ConfigService.updateConfig('outputMode', 'bilingual')
    await ConfigService.updateConfig('subtitleStylePreset', 'bilingual_simple')

    const legacy = await ConfigService.getConfig(true)
    expect(legacy.subtitleStylePreset).toBe('bilingual_simple')
    expect(legacy.subtitleStyle?.presetId).toBe('bilingual_simple')
    expect(legacy.subtitleStyle?.translated.fontSize).toBe(48)
    expect(legacy.subtitleStyle?.original.fontSize).toBe(28)
  })

  it('provides and persists structured subtitle styles', async () => {
    const defaults = await ConfigService.getConfig(true)
    expect(defaults.subtitleStyle?.presetId).toBeTruthy()
    expect(defaults.subtitleStyle?.translated.fontSize).toBeGreaterThan(0)

    await ConfigService.updateConfig('outputMode', 'bilingual')
    await ConfigService.updateConfig('subtitleStyle', {
      presetId: 'bilingual_study',
      original: { fontFamily: 'Source Han Sans SC', fontSize: 36, primaryColor: '#112233' },
      translated: { fontSize: 50, primaryColor: '#AABBCC' },
      lineGap: 8,
      background: { enabled: true, color: '#000000', opacity: 70, padding: 3 }
    })

    const saved = await ConfigService.getConfig(true)
    expect(saved.subtitleStyle?.presetId).toBe('bilingual_study')
    expect(saved.subtitleStyle?.original.fontFamily).toBe('Source Han Sans SC')
    expect(saved.subtitleStyle?.original.fontSize).toBe(36)
    expect(saved.subtitleStyle?.original.primaryColor).toBe('#112233')
    expect(saved.subtitleStyle?.translated.fontSize).toBe(50)
    expect(saved.subtitleStyle?.lineGap).toBe(8)
    expect(saved.subtitleStyle?.background).toMatchObject({ enabled: true, color: '#000000', opacity: 70, padding: 3 })
  })

  it('defaults TMDB auto search to off', async () => {
    const defaults = await ConfigService.getConfig(true)
    expect(defaults.metadataAutoSearchEnabled).toBe(false)
  })

  it('provides and persists OCR long-video settings', async () => {
    const defaults = await ConfigService.getConfig(true)
    expect(defaults.ocrMaxSeconds).toBe(14400)
    expect(defaults.ocrChunkSeconds).toBe(1800)
    expect(defaults.ocrJobIdleTimeoutMs).toBe(60 * 60 * 1000)
    expect(defaults.ocrJobAbsoluteTimeoutMs).toBe(6 * 60 * 60 * 1000)

    await ConfigService.updateConfig('ocrMaxSeconds', 21600)
    await ConfigService.updateConfig('ocrChunkSeconds', 3600)
    await ConfigService.updateConfig('ocrChunkRetries', 2)

    const saved = await ConfigService.getConfig(true)
    expect(saved.ocrMaxSeconds).toBe(21600)
    expect(saved.ocrChunkSeconds).toBe(3600)
    expect(saved.ocrChunkRetries).toBe(2)
  })
})

describe('ConfigService API key env fallback', () => {
  const originalAsrApiKey = process.env.ASR_API_KEY
  const originalOcrApiKey = process.env.OCR_API_KEY
  const originalAllInOne = process.env.SUBX_ALL_IN_ONE

  afterEach(() => {
    if (originalAsrApiKey === undefined) delete process.env.ASR_API_KEY
    else process.env.ASR_API_KEY = originalAsrApiKey
    if (originalOcrApiKey === undefined) delete process.env.OCR_API_KEY
    else process.env.OCR_API_KEY = originalOcrApiKey
    if (originalAllInOne === undefined) delete process.env.SUBX_ALL_IN_ONE
    else process.env.SUBX_ALL_IN_ONE = originalAllInOne
  })

  it('falls back to ASR_API_KEY when the saved key is empty', async () => {
    process.env.ASR_API_KEY = 'env-asr-key'
    await ConfigService.updateConfig('asrApiKey', '')

    const config = await ConfigService.getConfig(true)
    expect(config.asrApiKey).toBe('env-asr-key')
  })

  it('falls back to OCR_API_KEY when the saved key is empty', async () => {
    process.env.OCR_API_KEY = 'env-ocr-key'
    await ConfigService.updateConfig('ocrApiKey', '')

    const config = await ConfigService.getConfig(true)
    expect(config.ocrApiKey).toBe('env-ocr-key')
  })

  it('prefers ASR_API_KEY over a different saved key in all-in-one mode', async () => {
    process.env.SUBX_ALL_IN_ONE = 'true'
    process.env.ASR_API_KEY = 'env-asr-key'
    await ConfigService.updateConfig('asrApiKey', 'saved-asr-key')

    const config = await ConfigService.getConfig(true)
    expect(config.asrApiKey).toBe('env-asr-key')
  })

  it('encrypts and decrypts the fallback provider API key', async () => {
    await ConfigService.updateConfig('fallbackApiKey', 'fallback-secret-key')
    const saved = await ConfigService.getConfig(true)
    expect(saved.fallbackApiKey).toBe('fallback-secret-key')
    expect(saved.fallbackProviderType).toBe('openai-compatible')
    expect(saved.fallbackProviderEnabled).toBe(false)
  })

  it('keeps the saved ASR key over ASR_API_KEY in split mode', async () => {
    process.env.SUBX_ALL_IN_ONE = 'false'
    process.env.ASR_API_KEY = 'env-asr-key'
    await ConfigService.updateConfig('asrApiKey', 'saved-asr-key')

    const config = await ConfigService.getConfig(true)
    expect(config.asrApiKey).toBe('saved-asr-key')
  })
})

describe('ConfigService secret decryption errors', () => {
  const originalSecretKey = process.env.SUBX_SECRET_KEY

  afterEach(async () => {
    if (originalSecretKey === undefined) delete process.env.SUBX_SECRET_KEY
    else process.env.SUBX_SECRET_KEY = originalSecretKey
    const { resetSecretKeyCache } = await import('../secret')
    resetSecretKeyCache()
  })

  it('reports failed keys and clears the error after a new value', async () => {
    const { resetSecretKeyCache } = await import('../secret')
    const { useDb } = await import('../db')

    process.env.SUBX_SECRET_KEY = 'subx-test-key-a'
    resetSecretKeyCache()
    await ConfigService.updateConfig('apiKey', 'secret-a')

    process.env.SUBX_SECRET_KEY = 'subx-test-key-b'
    resetSecretKeyCache()
    const broken = await ConfigService.getConfig(true)
    expect(broken.secretDecryptErrors).toContain('apiKey')
    expect(broken.apiKey).toBe('')

    const db = useDb()
    const before = (db.prepare('SELECT value FROM config WHERE key = ?').get('apiKey') as any)?.value
    expect(String(before)).toMatch(/^enc:v1:/)

    await ConfigService.updateConfig('apiKey', 'secret-b')
    const fixed = await ConfigService.getConfig(true)
    expect(fixed.apiKey).toBe('secret-b')
    expect(fixed.secretDecryptErrors).not.toContain('apiKey')
  })

  it('clears the error when the key is written as empty', async () => {
    const { resetSecretKeyCache } = await import('../secret')
    const { useDb } = await import('../db')

    process.env.SUBX_SECRET_KEY = 'subx-test-key-a'
    resetSecretKeyCache()
    await ConfigService.updateConfig('apiKey', 'secret-a')

    process.env.SUBX_SECRET_KEY = 'subx-test-key-b'
    resetSecretKeyCache()
    const broken = await ConfigService.getConfig(true)
    expect(broken.secretDecryptErrors).toContain('apiKey')

    await ConfigService.updateConfig('apiKey', '')
    const after = (useDb().prepare('SELECT value FROM config WHERE key = ?').get('apiKey') as any)?.value
    expect(after).toBe('')
    const fixed = await ConfigService.getConfig(true)
    expect(fixed.apiKey).toBe('')
    expect(fixed.secretDecryptErrors).not.toContain('apiKey')
  })
})

describe('ConfigService secret lazy encryption', () => {
  const keys = [
    'apiKey',
    'asrApiKey',
    'asrCloudApiKey',
    'fallbackApiKey',
    'ocrApiKey',
    'integrationWebhookToken',
    'metadataApiKey'
  ] as const
  const originalAsrApiKey = process.env.ASR_API_KEY
  const originalOcrApiKey = process.env.OCR_API_KEY

  afterEach(() => {
    if (originalAsrApiKey === undefined) delete process.env.ASR_API_KEY
    else process.env.ASR_API_KEY = originalAsrApiKey
    if (originalOcrApiKey === undefined) delete process.env.OCR_API_KEY
    else process.env.OCR_API_KEY = originalOcrApiKey
  })

  it('encrypts every legacy plaintext secret on read', async () => {
    delete process.env.ASR_API_KEY
    delete process.env.OCR_API_KEY
    const { useDb } = await import('../db')
    const db = useDb()
    const stmt = db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES (?, ?, datetime('now'))")
    const plaintext: Record<string, string> = {}
    for (const key of keys) {
      plaintext[key] = `legacy-${key}-value`
      stmt.run(key, plaintext[key])
    }

    const config = await ConfigService.getConfig(true)
    for (const key of keys) {
      expect((config as any)[key]).toBe(plaintext[key])
      const stored = String((db.prepare('SELECT value FROM config WHERE key = ?').get(key) as any)?.value || '')
      expect(stored).toMatch(/^enc:v1:/)
      expect(stored).not.toContain(plaintext[key])
    }
    expect(config.secretDecryptErrors).toEqual([])
  })

  it('reports all undecryptable secrets and clears errors once plaintext is stored', async () => {
    const { resetSecretKeyCache } = await import('../secret')
    const { useDb } = await import('../db')
    const originalSecretKey = process.env.SUBX_SECRET_KEY
    try {
      process.env.SUBX_SECRET_KEY = 'subx-lazy-key-a'
      resetSecretKeyCache()
      for (const key of keys) await ConfigService.updateConfig(key, `value-${key}`)

      process.env.SUBX_SECRET_KEY = 'subx-lazy-key-b'
      resetSecretKeyCache()
      const broken = await ConfigService.getConfig(true)
      for (const key of keys) {
        expect(broken.secretDecryptErrors).toContain(key)
        expect((broken as any)[key]).toBe('')
      }

      const db = useDb()
      db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('metadataApiKey', 'plaintext-again', datetime('now'))").run()
      const recovered = await ConfigService.getConfig(true)
      expect(recovered.metadataApiKey).toBe('plaintext-again')
      expect(recovered.secretDecryptErrors).not.toContain('metadataApiKey')
      const stored = String((db.prepare('SELECT value FROM config WHERE key = ?').get('metadataApiKey') as any)?.value || '')
      expect(stored).toMatch(/^enc:v1:/)
    } finally {
      if (originalSecretKey === undefined) delete process.env.SUBX_SECRET_KEY
      else process.env.SUBX_SECRET_KEY = originalSecretKey
      resetSecretKeyCache()
    }
  })
})

describe('ConfigService secret masking', () => {
  it('never exposes prefix or suffix for any non-empty length', async () => {
    const { maskSecret } = await import('../config')
    expect(maskSecret('')).toBe('')
    for (const secret of ['a', '12345678', '123456789', '1234567890abcdef']) {
      const masked = maskSecret(secret)
      expect(masked).toBe('********')
      expect(masked).not.toContain(secret.slice(0, 1))
      expect(masked).not.toContain(secret.slice(-1))
    }
    expect(maskSecret('', true)).toBe('********')
    expect(maskSecret('anything', true)).toBe('********')
  })
})
