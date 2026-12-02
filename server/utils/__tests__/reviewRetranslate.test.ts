import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

vi.mock('../config', () => ({
  ConfigService: {
    getConfig: vi.fn(async () => ({
      providerType: 'openai-compatible',
      apiKey: 'test-key',
      apiBaseUrl: '',
      maxRetries: 1,
      chunkSize: 3000,
      glossary: {},
      customStylePresets: []
    }))
  }
}))

vi.mock('../providers/registry', () => ({
  createProvider: vi.fn(() => ({})),
  normalizeProviderType: vi.fn((type: string) => type || 'openai-compatible')
}))

vi.mock('../taskTranslate', () => ({
  translateChunkWithRetry: vi.fn(async (_provider: any, chunk: any[]) => ({
    entries: chunk.map(entry => ({ ...entry, translatedText: `译-${entry.id}` }))
  })),
  withTranslationSessionLock: vi.fn(async (_sessionId: string, run: () => Promise<any>) => run())
}))

vi.mock('../glossary', () => ({
  GlossaryService: { resolve: vi.fn(() => ({})) }
}))

vi.mock('../reviewVersions', () => ({
  ReviewVersionService: { snapshot: vi.fn(() => null) }
}))

vi.mock('../subtitle', () => ({
  SubtitleService: {
    chunkByTokens: vi.fn((entries: any[]) => [entries]),
    repairTranslatedEntries: vi.fn((entries: any[]) => ({ entries })),
    validateTranslatedEntries: vi.fn(() => []),
    normalizeComparisonText: vi.fn((value: unknown) => String(value || '').trim())
  }
}))

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-review-retranslate-'))
let db: any
let runReviewRetranslate: typeof import('../reviewRetranslate').runReviewRetranslate

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'test.db')
  db = (await import('../db')).useDb()
  runReviewRetranslate = (await import('../reviewRetranslate')).runReviewRetranslate
  db.prepare(`
    INSERT INTO tasks (task_id, file_path, model, status, subtitle_format, subtitle_style_preset, bilingual_layout, target_lang, output_mode)
    VALUES ('retranslate-task', '/tmp/retranslate.srt', 'm', 'review', 'srt', 'bilingual_simple', 'translated_first', 'zh-CN', 'translated')
  `).run()
})

afterAll(() => {
  try { db?.close?.() } catch { /* ignore */ }
  rmSync(tempRoot, { recursive: true, force: true })
})

beforeEach(() => {
  db.prepare("DELETE FROM task_logs WHERE task_id = 'retranslate-task'").run()
  db.prepare("DELETE FROM task_review_entries WHERE task_id = 'retranslate-task'").run()
  for (const [id, text] of [['1', 'One'], ['2', 'Two'], ['3', 'Three']]) {
    db.prepare(`
      INSERT INTO task_review_entries (task_id, subtitle_id, start_time, end_time, original_text, translated_text, final_text, review_status, review_reasons, quality_issues, sort_order)
      VALUES ('retranslate-task', ?, '00:00:01,000', '00:00:02,000', ?, ?, ?, 'translated', '[]', '[]', ?)
    `).run(id, text, `old-${id}`, `old-final-${id}`, Number(id) - 1)
  }
})

describe('runReviewRetranslate', () => {
  it('updates every requested entry and reports actual rows and missing ids', async () => {
    const result = await runReviewRetranslate({
      taskId: 'retranslate-task',
      subtitleIds: ['1', '2', '3']
    })

    expect(result.requested).toBe(3)
    expect(result.updated).toBe(3)
    expect(result.missing).toEqual([])
    expect(result.entries).toHaveLength(3)

    const rows = db.prepare(`
      SELECT subtitle_id, translated_text, final_text
      FROM task_review_entries
      WHERE task_id = 'retranslate-task'
      ORDER BY subtitle_id ASC
    `).all() as any[]
    expect(rows).toEqual([
      { subtitle_id: '1', translated_text: '译-1', final_text: '译-1' },
      { subtitle_id: '2', translated_text: '译-2', final_text: '译-2' },
      { subtitle_id: '3', translated_text: '译-3', final_text: '译-3' }
    ])
  })

  it('reports success counts for preview-only A/B runs without persisting rows', async () => {
    const result = await runReviewRetranslate({
      taskId: 'retranslate-task',
      subtitleIds: ['1', '2', '3'],
      persist: false
    })
    expect(result.updated).toBe(3)
    expect(result.failed).toEqual([])
    expect(result.partial).toBe(false)
    const row = db.prepare("SELECT translated_text FROM task_review_entries WHERE task_id = 'retranslate-task' AND subtitle_id = '1'").get() as any
    expect(row.translated_text).toBe('old-1')
  })

  it('logs actual processed rows and skips missing ids', async () => {
    const result = await runReviewRetranslate({
      taskId: 'retranslate-task',
      subtitleIds: ['1', '404']
    })

    expect(result.requested).toBe(2)
    expect(result.found).toBe(1)
    expect(result.updated).toBe(1)
    expect(result.missing).toEqual(['404'])
    expect(result.entries).toHaveLength(1)
    const logs = db.prepare("SELECT message FROM task_logs WHERE task_id = 'retranslate-task' ORDER BY id ASC").all() as any[]
    expect(logs.some(log => String(log.message).includes('1 条字幕'))).toBe(true)
    expect(logs.some(log => String(log.message).includes('1 条缺失'))).toBe(true)
  })

  it('keeps old translations when a model fallback returns the original text', async () => {
    const translate = vi.mocked((await import('../taskTranslate')).translateChunkWithRetry)
    translate.mockImplementationOnce(async (_provider: any, chunk: any[]) => ({
      entries: chunk.map(entry => ({
        ...entry,
        translatedText: String(entry.id) === '1' ? entry.text : `译-${entry.id}`
      })),
      diagnostics: {
        chunkIndex: 0,
        initialSize: chunk.length,
        retryAttempts: 0,
        validationFailures: 1,
        singleRetryAttempts: 0,
        singleRetrySuccesses: 0,
        singleRetryFailures: 0,
        fallbackCount: 1,
        missingIds: ['1'],
        contaminatedIds: [],
        reviewIds: [],
        finalStatus: 'fallback'
      }
    }))

    const result = await runReviewRetranslate({
      taskId: 'retranslate-task',
      subtitleIds: ['1', '2']
    })

    expect(result.failed).toEqual(['1'])
    expect(result.partial).toBe(true)
    expect(result.updated).toBe(1)
    const rows = db.prepare(`
      SELECT subtitle_id, translated_text, final_text
      FROM task_review_entries
      WHERE task_id = 'retranslate-task' AND subtitle_id IN ('1', '2')
      ORDER BY subtitle_id ASC
    `).all() as any[]
    expect(rows).toEqual([
      { subtitle_id: '1', translated_text: 'old-1', final_text: 'old-final-1' },
      { subtitle_id: '2', translated_text: '译-2', final_text: '译-2' }
    ])
  })

  it('rejects retranslation for cancelled tasks with 409', async () => {
    vi.stubGlobal('createError', (options: any) => Object.assign(new Error(options?.message || 'error'), options))
    db.prepare("UPDATE tasks SET status = 'cancelled' WHERE task_id = 'retranslate-task'").run()
    try {
      await expect(runReviewRetranslate({ taskId: 'retranslate-task', subtitleIds: ['1'] }))
        .rejects.toMatchObject({ statusCode: 409 })
    } finally {
      db.prepare("UPDATE tasks SET status = 'review' WHERE task_id = 'retranslate-task'").run()
    }
  })
})
