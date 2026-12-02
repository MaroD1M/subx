import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SubtitleEntry } from '../../../types'

vi.mock('../taskLog', () => ({ writeTaskLog: vi.fn() }))
vi.mock('../db', () => ({
  useDb: () => ({
    prepare: () => ({ get: () => undefined, run: vi.fn() })
  })
}))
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

import { TranslationService } from '../translation'
import { translateSubtitles } from '../taskTranslate'

const entries: SubtitleEntry[] = [
  { id: '1', startTime: '00:00:00,000', endTime: '00:00:01,000', text: 'One' },
  { id: '2', startTime: '00:00:01,000', endTime: '00:00:02,000', text: 'Two' },
  { id: '3', startTime: '00:00:02,000', endTime: '00:00:03,000', text: 'Three' },
  { id: '4', startTime: '00:00:03,000', endTime: '00:00:04,000', text: 'Four' }
]

function runTranslate(chunks: SubtitleEntry[][]) {
  return translateSubtitles({
    taskId: 'task-fallback',
    task: {
      model: 'test-model',
      targetLanguage: 'zh',
      forceRetranslate: true,
      outputMode: 'translated',
      stylePreset: '',
      stylePrompt: '',
      seriesKey: ''
    } as any,
    config: {
      maxRetries: 1,
      fallbackProviderEnabled: false,
      translationMemoryEnabled: false,
      translationMode: 'batch',
      glossary: {}
    },
    runtimeConfig: { apiKey: 'test-key' },
    allEntries: chunks.flat(),
    chunks,
    chunkOffsets: chunks.map((_, index) => chunks.slice(0, index).reduce((sum, chunk) => sum + chunk.length, 0)),
    totalChunks: chunks.length,
    signal: new AbortController().signal,
    updateStatus: vi.fn(async () => {})
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('translateSubtitles fallbackCount', () => {
  it('returns the total fallback count when every entry falls back', async () => {
    vi.spyOn(TranslationService, 'translateChunk').mockRejectedValue(new Error('request failed'))

    const result = await runTranslate([entries])

    expect(result.fallbackCount).toBe(entries.length)
    expect(result.fallbackCount).toBeGreaterThan(0)
  })

  it('returns a partial fallback count when only some entries fall back', async () => {
    vi.spyOn(TranslationService, 'translateChunk').mockResolvedValue([
      { ...entries[0]!, translatedText: '一' },
      { ...entries[1]!, translatedText: '二' }
    ])

    const result = await runTranslate([entries])

    expect(result.fallbackCount).toBe(2)
    expect(result.fallbackCount).toBeGreaterThan(0)
  })
})
