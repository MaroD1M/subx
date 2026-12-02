import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SubtitleEntry } from '../../../types'
import { TranslationService } from '../translation'
import { TaskCancelledError } from '../taskState'
import { translateChunkWithRetry, buildTranslationSessionId } from '../taskTranslate'

vi.mock('../taskLog', () => ({ writeTaskLog: vi.fn() }))
vi.mock('../db', () => ({ useDb: () => ({ prepare: () => ({ get: () => ({ status: 'translating' }) }) }) }))

describe('buildTranslationSessionId', () => {
  it('shares one session for the same series, provider, model and target language', () => {
    const input = { taskId: 'task-1', seriesKey: 'show-a', providerType: 'openai-compatible', model: 'gpt', targetLanguage: 'zh-CN' }
    expect(buildTranslationSessionId(input)).toBe(buildTranslationSessionId({ ...input, taskId: 'task-2' }))
  })

  it('separates sessions by series, model and target language', () => {
    const base = { taskId: 'task-1', seriesKey: 'show-a', providerType: 'openai-compatible', model: 'gpt', targetLanguage: 'zh-CN' }
    const ids = new Set([
      buildTranslationSessionId(base),
      buildTranslationSessionId({ ...base, seriesKey: 'show-b' }),
      buildTranslationSessionId({ ...base, model: 'other' }),
      buildTranslationSessionId({ ...base, targetLanguage: 'ja' })
    ])
    expect(ids.size).toBe(4)
  })

  it('falls back to the task id when no series key is available', () => {
    expect(buildTranslationSessionId({ taskId: 'task-1', providerType: 'openai-compatible', model: 'gpt', targetLanguage: 'zh-CN' }))
      .toBe('subx-task-task-1')
    expect(buildTranslationSessionId({ taskId: 'task-1', seriesKey: '  ', providerType: 'openai-compatible', model: 'gpt', targetLanguage: 'zh-CN', suffix: '-fallback' }))
      .toBe('subx-task-task-1-fallback')
  })

  it('separates shared series sessions by api key, base url and prompt version', () => {
    const base = {
      taskId: 'task-1',
      seriesKey: 'show-a',
      providerType: 'openai-compatible',
      model: 'gpt',
      targetLanguage: 'zh-CN',
      apiKey: 'key-a',
      baseUrl: 'https://a.example/v1',
      promptVersion: 3
    }
    const ids = new Set([
      buildTranslationSessionId(base),
      buildTranslationSessionId({ ...base, apiKey: 'key-b' }),
      buildTranslationSessionId({ ...base, baseUrl: 'https://b.example/v1' }),
      buildTranslationSessionId({ ...base, promptVersion: 4 })
    ])
    expect(ids.size).toBe(4)
  })

  it('creates a fresh session for forced retranslation runs', () => {
    const base = { taskId: 'task-1', seriesKey: 'show-a', providerType: 'openai-compatible', model: 'gpt', targetLanguage: 'zh-CN', apiKey: 'key-a' }
    expect(buildTranslationSessionId({ ...base, suffix: '-force-task-1' }))
      .not.toBe(buildTranslationSessionId(base))
  })
})

const chunk: SubtitleEntry[] = [
  { id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: 'Hello' },
  { id: '2', startTime: '00:00:01,000', endTime: '00:00:02,000', text: 'World' }
]

const base = {
  targetLanguage: 'zh',
  glossary: {},
  previousContext: [] as SubtitleEntry[],
  model: 'test-model',
  taskId: 'task-1',
  chunkIndex: 0,
  stylePrompt: '',
  maxRetries: 0
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('translateChunkWithRetry', () => {
  it('returns translations in the original chunk order', async () => {
    vi.spyOn(TranslationService, 'translateChunk').mockResolvedValue([
      { ...chunk[1]!, translatedText: '世界' },
      { ...chunk[0]!, translatedText: '你好' }
    ])

    const result = await translateChunkWithRetry({} as any, chunk, base.targetLanguage, base.glossary, base.previousContext, base.model, base.taskId, base.chunkIndex, base.stylePrompt, base.maxRetries)

    expect(result.entries.map(entry => entry.translatedText)).toEqual(['你好', '世界'])
    expect(result.diagnostics.finalStatus).toBe('ok')
  })

  it('falls back to source text when every request fails', async () => {
    vi.spyOn(TranslationService, 'translateChunk').mockRejectedValue(new Error('request failed'))

    const result = await translateChunkWithRetry({} as any, chunk, base.targetLanguage, base.glossary, base.previousContext, base.model, base.taskId, base.chunkIndex, base.stylePrompt, base.maxRetries)

    expect(result.entries.map(entry => entry.translatedText)).toEqual(['Hello', 'World'])
    expect(result.diagnostics.fallbackCount).toBe(2)
    expect(result.diagnostics.finalStatus).toBe('fallback')
  })

  it('propagates cancellation without falling back', async () => {
    vi.spyOn(TranslationService, 'translateChunk').mockRejectedValue(new TaskCancelledError())

    await expect(translateChunkWithRetry({} as any, chunk, base.targetLanguage, base.glossary, base.previousContext, base.model, base.taskId, base.chunkIndex, base.stylePrompt, base.maxRetries))
      .rejects.toBeInstanceOf(TaskCancelledError)
  })

  it('counts a single-entry retry as success', async () => {
    vi.spyOn(TranslationService, 'translateChunk')
      .mockResolvedValueOnce([{ ...chunk[0]!, translatedText: '你好' }])
      .mockResolvedValueOnce([{ ...chunk[1]!, translatedText: '世界' }])

    const result = await translateChunkWithRetry({} as any, chunk, base.targetLanguage, base.glossary, base.previousContext, base.model, base.taskId, base.chunkIndex, base.stylePrompt, 1)

    expect(result.diagnostics.singleRetryAttempts).toBe(1)
    expect(result.diagnostics.singleRetrySuccesses).toBe(1)
    expect(result.diagnostics.singleRetryFailures).toBe(0)
    expect(result.diagnostics.fallbackCount).toBe(0)
  })

  it('counts a single-entry retry as failure without double counting', async () => {
    vi.spyOn(TranslationService, 'translateChunk')
      .mockResolvedValueOnce([{ ...chunk[0]!, translatedText: '你好' }])
      .mockResolvedValueOnce([])

    const result = await translateChunkWithRetry({} as any, chunk, base.targetLanguage, base.glossary, base.previousContext, base.model, base.taskId, base.chunkIndex, base.stylePrompt, 1)

    expect(result.diagnostics.singleRetryAttempts).toBe(1)
    expect(result.diagnostics.singleRetrySuccesses).toBe(0)
    expect(result.diagnostics.singleRetryFailures).toBe(1)
    expect(result.diagnostics.fallbackCount).toBe(1)
  })

  it('adds same-as-source and contaminated results to reviewIds', async () => {
    const reviewChunk: SubtitleEntry[] = [
      { id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: 'This is a fairly long normal sentence.' },
      { id: '2', startTime: '00:00:01,000', endTime: '00:00:02,000', text: 'Fine' },
      { id: '3', startTime: '00:00:02,000', endTime: '00:00:03,000', text: 'Bye' }
    ]
    vi.spyOn(TranslationService, 'translateChunk').mockResolvedValue([
      { ...reviewChunk[0]!, translatedText: 'This is a fairly long normal sentence.' },
      { ...reviewChunk[1]!, translatedText: '- first line\n- second line\n- third line' },
      { ...reviewChunk[2]!, translatedText: '再见' }
    ])

    const result = await translateChunkWithRetry({} as any, reviewChunk, base.targetLanguage, base.glossary, base.previousContext, base.model, base.taskId, base.chunkIndex, base.stylePrompt, 0)

    expect(result.diagnostics.reviewIds).toContain('1')
    expect(result.diagnostics.reviewIds).toContain('2')
    expect(result.diagnostics.reviewIds).not.toContain('3')
    expect(result.diagnostics.reviewIds.length).toBeLessThanOrEqual(50)
  })

  it('does not flag acceptable same-text entries for review', async () => {
    const reviewChunk: SubtitleEntry[] = [
      { id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: '[MUSIC PLAYING]' }
    ]
    vi.spyOn(TranslationService, 'translateChunk').mockResolvedValue([
      { ...reviewChunk[0]!, translatedText: '[MUSIC PLAYING]' }
    ])

    const result = await translateChunkWithRetry({} as any, reviewChunk, base.targetLanguage, base.glossary, base.previousContext, base.model, base.taskId, base.chunkIndex, base.stylePrompt, 0)

    expect(result.diagnostics.reviewIds).toEqual([])
  })
})
