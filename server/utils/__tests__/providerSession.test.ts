import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SubtitleEntry } from '../../../types'

vi.mock('../taskLog', () => ({ writeTaskLog: vi.fn() }))
vi.mock('../db', async () => {
  const { default: Database } = await import('better-sqlite3')
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE translations_cache (
      hash TEXT PRIMARY KEY,
      original_text TEXT,
      translated_text TEXT,
      model TEXT,
      target_language TEXT,
      updated_at TEXT
    );
    CREATE TABLE task_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT,
      chunk_index INTEGER,
      model TEXT,
      raw_request TEXT,
      raw_response TEXT,
      response_meta TEXT,
      prompt_tokens INTEGER,
      completion_tokens INTEGER,
      total_tokens INTEGER
    );
  `)
  return { useDb: () => db }
})
vi.mock('../providers/registry', () => ({
  createProvider: vi.fn(() => ({ type: 'mock', supportsStreaming: false, complete: vi.fn() })),
  normalizeProviderType: (type: string) => type || 'mock'
}))
vi.mock('../series', () => ({
  SeriesService: { getProfileByKey: vi.fn(() => null) },
  resolveSeriesTranslationContext: vi.fn(() => ({ title: '', background: '', instructions: '' }))
}))
vi.mock('../translationMemory', () => ({
  TranslationMemoryService: { lookup: vi.fn(() => new Map()) }
}))
vi.mock('../glossary', () => ({
  GlossaryService: { resolve: vi.fn(() => ({})) }
}))
vi.mock('../taskState', async () => {
  const actual = await vi.importActual<typeof import('../taskState')>('../taskState')
  return { ...actual, ensureTaskNotCancelled: vi.fn(async () => {}) }
})

import { useDb } from '../db'
import { TranslationService } from '../translation'
import { SubtitleService } from '../subtitle'
import { translateSubtitles } from '../taskTranslate'
import { writeTaskLog } from '../taskLog'

function runTranslate(chunks: SubtitleEntry[][], taskOverrides: Record<string, any> = {}, taskId = 'task-stable', updateStatus: (taskId: string, status: string, progress: number, data?: any) => Promise<void> = vi.fn(async () => {})) {
  return translateSubtitles({
    taskId,
    task: {
      model: 'test-model',
      targetLanguage: 'zh',
      forceRetranslate: false,
      outputMode: 'translated',
      stylePreset: '',
      stylePrompt: '',
      seriesKey: 'series-a',
      ...taskOverrides
    } as any,
    config: {
      maxRetries: 1,
      fallbackProviderEnabled: false,
      translationMemoryEnabled: false,
      translationMode: 'batch',
      providerType: 'openai-compatible',
      glossary: {}
    },
    runtimeConfig: { apiKey: 'test-key', baseUrl: 'https://example.test/v1' },
    allEntries: chunks.flat(),
    chunks,
    chunkOffsets: chunks.map((_, index) => chunks.slice(0, index).reduce((sum, chunk) => sum + chunk.length, 0)),
    totalChunks: chunks.length,
    signal: new AbortController().signal,
    updateStatus
  })
}

function makeEntries(ids: string[], texts: string[]): SubtitleEntry[] {
  return ids.map((id, index) => ({
    id,
    startTime: `00:00:0${index},000`,
    endTime: `00:00:0${index + 1},000`,
    text: texts[index]!
  }))
}

beforeEach(() => {
  const db = useDb()
  db.exec('DELETE FROM translations_cache; DELETE FROM task_responses;')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('translateSubtitles execution logs', () => {
  it('logs preparation, glossary, chunk work and completion summary', async () => {
    ;(writeTaskLog as any).mockClear?.()
    const entries = makeEntries(['1'], ['Hello'])
    vi.spyOn(TranslationService, 'translateChunk').mockResolvedValue([
      { ...entries[0]!, translatedText: '你好' }
    ])
    const updateStatus = vi.fn(async (_id: string, _status: string, _progress: number, data?: any) => {
      if (data?.log) writeTaskLog(_id, _status, 'info', String(data.log))
    })
    await runTranslate([entries], { targetLanguage: 'zh-CN', stylePreset: 'default' }, 'task-logs', updateStatus)
    const messages: string[] = (writeTaskLog as any).mock.calls.map((call: any[]) => String(call[3] || ''))
    expect(messages.some(message => message.includes('[准备]') && message.includes('简体中文（zh-CN）'))).toBe(true)
    expect(messages.some(message => message.includes('[术语表]'))).toBe(true)
    expect(messages.some(message => message.includes('[AI] 块 #1 开始翻译'))).toBe(true)
    expect(messages.some(message => message.includes('[AI] 块 #1 翻译完成'))).toBe(true)
    expect(messages.some(message => message.includes('[翻译] 全部完成'))).toBe(true)
  })
})

describe('translateSubtitles series stable cache', () => {
  it('reuses the stable cache when the exact context key misses', async () => {
    const entries = makeEntries(['1'], ['Hello'])
    vi.spyOn(SubtitleService, 'computeCacheHash').mockReturnValue('exact-hash')
    vi.spyOn(SubtitleService, 'computeStableCacheHash').mockReturnValue('stable-hash')
    vi.spyOn(SubtitleService, 'getCachedTranslations').mockImplementation(hashes => {
      const result = new Map<string, string>()
      if (hashes.includes('stable-hash')) result.set('stable-hash', '你好')
      return result
    })
    const translateSpy = vi.spyOn(TranslationService, 'translateChunk')

    const result = await runTranslate([entries])

    expect(result.translatedEntries[0]?.translatedText).toBe('你好')
    expect(translateSpy).not.toHaveBeenCalled()
  })

  it('overwrites an existing stable cache entry after forceRetranslate', async () => {
    const entries = makeEntries(['1'], ['Hello'])
    const db = useDb()
    db.prepare("INSERT INTO translations_cache (hash, original_text, translated_text, model, target_language, updated_at) VALUES ('stable-hash', 'Hello', '旧译', 'test-model', 'zh', datetime('now'))").run()
    vi.spyOn(SubtitleService, 'computeCacheHash').mockReturnValue('exact-hash')
    vi.spyOn(SubtitleService, 'computeStableCacheHash').mockReturnValue('stable-hash')
    const getCachedSpy = vi.spyOn(SubtitleService, 'getCachedTranslations')
    vi.spyOn(TranslationService, 'translateChunk').mockResolvedValue([
      { ...entries[0]!, translatedText: '新译' }
    ])

    const result = await runTranslate([entries], { forceRetranslate: true })

    expect(result.translatedEntries[0]?.translatedText).toBe('新译')
    expect(getCachedSpy).not.toHaveBeenCalled()
    const row = db.prepare("SELECT translated_text FROM translations_cache WHERE hash = 'stable-hash'").get() as any
    expect(row?.translated_text).toBe('新译')
  })

  it('keeps the first normal stable write when the entry already exists', async () => {
    const entries = makeEntries(['1'], ['Hello'])
    const db = useDb()
    db.prepare("INSERT INTO translations_cache (hash, original_text, translated_text, model, target_language, updated_at) VALUES ('stable-hash', 'Hello', '旧译', 'test-model', 'zh', datetime('now'))").run()
    vi.spyOn(SubtitleService, 'computeCacheHash').mockReturnValue('exact-hash')
    vi.spyOn(SubtitleService, 'computeStableCacheHash').mockReturnValue('stable-hash')
    vi.spyOn(SubtitleService, 'getCachedTranslations').mockReturnValue(new Map())
    vi.spyOn(TranslationService, 'translateChunk').mockResolvedValue([
      { ...entries[0]!, translatedText: '新译' }
    ])

    await runTranslate([entries])

    const row = db.prepare("SELECT translated_text FROM translations_cache WHERE hash = 'stable-hash'").get() as any
    expect(row?.translated_text).toBe('旧译')
  })
})

describe('translateSubtitles cache pollution guards', () => {
  it('does not cache contaminated translations', async () => {
    const entries = makeEntries(['1'], ['Hello'])
    vi.spyOn(TranslationService, 'translateChunk').mockResolvedValue([
      { ...entries[0]!, translatedText: '- first line\n- second line\n- third line' }
    ])

    await runTranslate([entries])

    const db = useDb()
    const row = db.prepare('SELECT COUNT(*) AS count FROM translations_cache').get() as any
    expect(Number(row?.count || 0)).toBe(0)
  })

  it('does not cache shifted translations', async () => {
    const entries = makeEntries(['1', '2'], ['Good morning', 'Good night'])
    vi.spyOn(TranslationService, 'translateChunk').mockResolvedValue([
      { ...entries[0]!, translatedText: 'Good night' },
      { ...entries[1]!, translatedText: '晚安' }
    ])

    await runTranslate([entries])

    const db = useDb()
    const rows = db.prepare('SELECT original_text FROM translations_cache').all() as any[]
    expect(rows.some(row => String(row.original_text) === 'Good morning')).toBe(false)
  })
})

describe('translateSubtitles diagnostics id mapping', () => {
  it('maps remapped chunk diagnostics back to original subtitle ids', async () => {
    const entries = makeEntries(['11', '12', '13', '14'], ['Alpha', 'Bravo', 'Charlie Brown is waiting here', 'Delta Echo is coming home'])
    const db = useDb()
    db.prepare('INSERT INTO task_responses (task_id, chunk_index, response_meta) VALUES (?, ?, ?)').run('task-diag', 0, JSON.stringify({ missingIds: ['3'] }))

    vi.spyOn(SubtitleService, 'computeCacheHash').mockImplementation(text => `exact:${text}`)
    vi.spyOn(SubtitleService, 'computeStableCacheHash').mockImplementation(text => `stable:${text}`)
    vi.spyOn(SubtitleService, 'getCachedTranslations').mockImplementation(hashes => {
      const result = new Map<string, string>()
      for (const hash of hashes) {
        if (hash === 'exact:Alpha') result.set(hash, '阿尔法')
      }
      return result
    })
    vi.spyOn(TranslationService, 'translateChunk').mockImplementation(async (_provider, chunk) => {
      return chunk
        .filter(entry => String(entry.id) !== '3')
        .map(entry => ({ ...entry, translatedText: `译${entry.id}` }))
    })

    const result = await runTranslate([entries], {}, 'task-diag')

    expect(result.translatedEntries.find(entry => String(entry.id) === '11')?.translatedText).toBe('阿尔法')
    const row = db.prepare('SELECT response_meta FROM task_responses WHERE task_id = ? AND chunk_index = 0').get('task-diag') as any
    const meta = JSON.parse(String(row?.response_meta || '{}'))
    expect(meta.missingIds).toContain('14')
    expect(meta.missingIds).not.toContain('3')
    expect(meta.chunkDiagnostics.missingIds).toContain('14')
    expect(meta.chunkDiagnostics.missingIds).not.toContain('3')
    expect(meta.chunkDiagnostics.reviewIds).toContain('14')
    expect(meta.chunkDiagnostics.reviewIds).not.toContain('3')
  })
})

describe('translateSubtitles shared series session', () => {
  it('serializes provider calls that share the same session', async () => {
    const entriesA = makeEntries(['1'], ['Alpha'])
    const entriesB = makeEntries(['1'], ['Bravo'])
    let active = 0
    let maxActive = 0

    vi.spyOn(TranslationService, 'translateChunk').mockImplementation(async (_provider, chunk) => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise(resolve => setTimeout(resolve, 30))
      active -= 1
      return chunk.map(entry => ({ ...entry, translatedText: `译${entry.text}` }))
    })

    const [first, second] = await Promise.all([
      runTranslate([entriesA], {}, 'task-session-a'),
      runTranslate([entriesB], {}, 'task-session-b')
    ])

    expect(maxActive).toBe(1)
    expect(first.translatedEntries[0]?.translatedText).toBe('译Alpha')
    expect(second.translatedEntries[0]?.translatedText).toBe('译Bravo')
  })
})
