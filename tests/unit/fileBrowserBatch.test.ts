import { describe, expect, it } from 'vitest'
import {
  batchRetryPolicyForPreset,
  buildBatchFileEntries,
  buildBatchFileEntry,
  buildBatchTaskPayload,
  buildBatchTrackPolicy,
  collectSelectedFiles,
  pickBatchTaskOptions
} from '~~/shared/fileBrowserBatch'
import type { BatchFileOverride, FileNode } from '~~/types'

function file(path: string, rootId?: string): FileNode {
  return { name: path.split('/').pop() || path, path, rootId, isDir: false }
}

const movie = file('movie.mkv', 'movies')
const episode = file('Show/episode10.mkv', 'movies')
const episode2 = file('Show/episode2.mkv', 'movies')

describe('file browser batch helpers', () => {
  it('collects selected files from meta in natural path order', () => {
    const meta = new Map<string, FileNode>([
      ['movies:Show/episode10.mkv', episode],
      ['movies:movie.mkv', movie],
      ['movies:Show/episode2.mkv', episode2]
    ])

    const selected = collectSelectedFiles(
      ['movies:Show/episode10.mkv', 'missing', 'movies:movie.mkv', 'movies:Show/episode2.mkv'],
      meta
    )

    expect(selected.map(node => node.path)).toEqual([
      'movie.mkv',
      'Show/episode2.mkv',
      'Show/episode10.mkv'
    ])
  })

  it('builds a file entry by preserving identity and merging the override', () => {
    const override: BatchFileOverride = {
      sourceType: 'embedded',
      trackIndex: 2,
      targetLanguage: 'en',
      trackPolicy: { subtitleLanguage: 'en', preferDefault: true }
    }

    expect(buildBatchFileEntry(episode, override, 'fallback')).toEqual({
      path: 'Show/episode10.mkv',
      rootId: 'movies',
      sourceType: 'embedded',
      trackIndex: 2,
      targetLanguage: 'en',
      trackPolicy: { subtitleLanguage: 'en', preferDefault: true }
    })
    expect(buildBatchFileEntry(file('clip.mp4'), undefined, 'fallback')).toEqual({
      path: 'clip.mp4',
      rootId: 'fallback'
    })
  })

  it('resolves per-file overrides using the selection key root fallback', () => {
    const overrides = {
      'fallback:Show/episode2.mkv': { sourceType: 'asr' as const, trackIndex: 1 },
      'fallback:movie.mkv': { subtitleFormat: 'vtt' as const }
    }
    const entries = buildBatchFileEntries(
      [file('Show/episode2.mkv'), file('movie.mkv'), file('other.mkv')],
      overrides,
      'fallback'
    )

    expect(entries).toEqual([
      { path: 'Show/episode2.mkv', rootId: 'fallback', sourceType: 'asr', trackIndex: 1 },
      { path: 'movie.mkv', rootId: 'fallback', subtitleFormat: 'vtt' },
      { path: 'other.mkv', rootId: 'fallback' }
    ])
  })

  it('maps retry presets to retry policies', () => {
    expect(batchRetryPolicyForPreset('quick')).toEqual({
      maxAttempts: 2,
      backoff: 'exponential',
      baseSeconds: 15,
      maxSeconds: 60
    })
    expect(batchRetryPolicyForPreset('persistent')).toEqual({
      maxAttempts: 5,
      backoff: 'exponential',
      baseSeconds: 30,
      maxSeconds: 600
    })
    expect(batchRetryPolicyForPreset('off')).toEqual({ maxAttempts: 1, retryOn: [] })
    expect(batchRetryPolicyForPreset('unknown')).toEqual({
      maxAttempts: 3,
      backoff: 'exponential',
      baseSeconds: 30,
      maxSeconds: 600
    })
  })

  it('builds track policy with auto languages omitted', () => {
    expect(buildBatchTrackPolicy({
      name: '',
      priority: 0,
      scheduledAt: '',
      retryPreset: 'default',
      dedupeEpisodes: true,
      subtitleLanguage: 'auto',
      audioLanguage: 'auto',
      preferDefault: true,
      allowForcedSubtitle: false,
      fallbackToAsr: true
    })).toEqual({
      subtitleLanguage: undefined,
      audioLanguage: undefined,
      preferDefault: true,
      allowForcedSubtitle: false,
      fallbackToAsr: true
    })
    expect(buildBatchTrackPolicy({
      name: '',
      priority: 0,
      scheduledAt: '',
      retryPreset: 'default',
      dedupeEpisodes: true,
      subtitleLanguage: 'zh',
      audioLanguage: 'ja'
    })).toMatchObject({ subtitleLanguage: 'zh', audioLanguage: 'ja' })
  })

  it('filters page-only options from the batch task payload', () => {
    expect(pickBatchTaskOptions({
      targetLanguage: 'ja',
      outputMode: 'bilingual',
      contentTitle: 'title',
      contentBackground: 'background',
      customInstructions: 'instructions'
    })).toEqual({ targetLanguage: 'ja', outputMode: 'bilingual' })
  })

  it('builds the full batch task payload without mutating inputs', () => {
    const overrides = {
      'movies:movie.mkv': { sourceType: 'embedded' as const, trackIndex: 2, targetLanguage: 'en' }
    }
    const options = {
      targetLanguage: 'ja',
      outputMode: 'bilingual',
      subtitleFormat: 'srt',
      contentTitle: 'ignored',
      contentBackground: 'ignored',
      customInstructions: 'ignored'
    }
    const payload = buildBatchTaskPayload({
      files: [movie, episode],
      overrides,
      fallbackRootId: 'movies',
      batchPolicy: {
        name: '  My batch  ',
        priority: '5',
        scheduledAt: '2026-01-02T03:04',
        retryPreset: 'quick',
        dedupeEpisodes: false,
        subtitleLanguage: 'zh',
        audioLanguage: 'auto',
        preferDefault: false,
        allowForcedSubtitle: true,
        fallbackToAsr: false
      },
      options
    })

    expect(payload.files).toEqual([
      {
        path: 'movie.mkv',
        rootId: 'movies',
        sourceType: 'embedded',
        trackIndex: 2,
        targetLanguage: 'en'
      },
      { path: 'Show/episode10.mkv', rootId: 'movies' }
    ])
    expect(payload.batch).toEqual({
      name: 'My batch',
      priority: 5,
      scheduledAt: new Date('2026-01-02T03:04').toISOString(),
      retryPolicy: {
        maxAttempts: 2,
        backoff: 'exponential',
        baseSeconds: 15,
        maxSeconds: 60
      }
    })
    expect(payload.dedupeEpisodes).toBe(false)
    expect(payload.trackPolicy).toEqual({
      subtitleLanguage: 'zh',
      audioLanguage: undefined,
      preferDefault: false,
      allowForcedSubtitle: true,
      fallbackToAsr: false
    })
    expect(payload.targetLanguage).toBe('ja')
    expect(payload.outputMode).toBe('bilingual')
    expect(payload.subtitleFormat).toBe('srt')
    expect(payload.contentTitle).toBeUndefined()
    expect(payload.contentBackground).toBeUndefined()
    expect(payload.customInstructions).toBeUndefined()
    expect(overrides['movies:movie.mkv']).toEqual({
      sourceType: 'embedded',
      trackIndex: 2,
      targetLanguage: 'en'
    })
  })

  it('omits an empty batch name and scheduling when not provided', () => {
    const payload = buildBatchTaskPayload({
      files: [movie],
      batchPolicy: {
        name: '   ',
        priority: 0,
        scheduledAt: '',
        retryPreset: 'default',
        dedupeEpisodes: true
      }
    })

    expect(payload.batch.name).toBeUndefined()
    expect(payload.batch.scheduledAt).toBeUndefined()
  })
})
