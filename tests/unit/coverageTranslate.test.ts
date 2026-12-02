import { describe, expect, it } from 'vitest'
import {
  chunkCoverageIgnoreFiles,
  buildCoverageTranslatePayload,
  coverageTranslateFileKey,
  coverageTranslateGroupKey,
  type CoverageTranslateDefaults,
  type CoverageTranslateFile,
  type CoverageTranslateOverride
} from '../../shared/coverageTranslate'
import { createSubtitleStyle } from '../../shared/subtitleStyles'

const files: CoverageTranslateFile[] = [
  { path: 'Show/S01E01.mkv', name: 'S01E01.mkv', rootId: 'tv', seriesKey: 'show', seriesTitle: 'Show' },
  { path: 'Show/S01E02.mkv', name: 'S01E02.mkv', rootId: 'tv', seriesKey: 'show', seriesTitle: 'Show' },
  { path: 'Movies/Film.mkv', name: 'Film.mkv', rootId: 'tv' }
]

const defaults: CoverageTranslateDefaults = {
  model: 'gpt-test',
  targetLanguage: 'zh-CN',
  outputMode: 'translated',
  subtitleFormat: 'srt',
  bilingualLayout: 'translated_first',
  stylePreset: 'default',
  subtitleStyle: createSubtitleStyle('mono_clean', 'translated'),
  trackPolicy: {
    subtitleLanguage: 'zh',
    preferDefault: true,
    allowForcedSubtitle: false,
    fallbackToAsr: true
  }
}

describe('coverage translate payload', () => {
  it('builds defaults with no per-file override', () => {
    const payload = buildCoverageTranslatePayload(files, {}, defaults)

    expect(payload.files).toEqual([
      { path: 'Show/S01E01.mkv', rootId: 'tv' },
      { path: 'Show/S01E02.mkv', rootId: 'tv' },
      { path: 'Movies/Film.mkv', rootId: 'tv' }
    ])
    expect(payload.defaults).toEqual(defaults)
  })

  it('adds an embedded subtitle track override only to the selected file', () => {
    const overrides: Record<string, CoverageTranslateOverride> = {
      [coverageTranslateFileKey(files[0]!)]: { sourceType: 'embedded', trackIndex: 2 }
    }

    const payload = buildCoverageTranslatePayload(files, overrides, defaults)

    expect(payload.files[0]).toEqual({ path: 'Show/S01E01.mkv', rootId: 'tv', sourceType: 'embedded', trackIndex: 2 })
    expect(payload.files[1]).toEqual({ path: 'Show/S01E02.mkv', rootId: 'tv' })
    expect(payload.files[2]).toEqual({ path: 'Movies/Film.mkv', rootId: 'tv' })
  })

  it('adds an ASR audio track override', () => {
    const overrides: Record<string, CoverageTranslateOverride> = {
      [coverageTranslateFileKey(files[2]!)]: { sourceType: 'asr', trackIndex: 1 }
    }

    const payload = buildCoverageTranslatePayload(files, overrides, defaults)

    expect(payload.files[2]).toEqual({ path: 'Movies/Film.mkv', rootId: 'tv', sourceType: 'asr', trackIndex: 1 })
  })

  it('splits more than 500 ignore files into bounded POST batches', () => {
    const paths = Array.from({ length: 501 }, (_, index) => ({ path: `Show/E${index}.mkv` }))
    const batches = chunkCoverageIgnoreFiles(paths)

    expect(batches).toHaveLength(3)
    expect(batches[0]).toHaveLength(200)
    expect(batches[1]).toHaveLength(200)
    expect(batches[2]).toHaveLength(101)
    expect(batches.flat()).toEqual(paths)
  })

  it('groups files by series key before falling back to directory', () => {
    expect(coverageTranslateGroupKey(files[0]!)).toBe('tv:series:show')
    expect(coverageTranslateGroupKey(files[1]!)).toBe(coverageTranslateGroupKey(files[0]!))
    expect(coverageTranslateGroupKey(files[2]!)).toBe('tv:dir:Movies')
  })
})
