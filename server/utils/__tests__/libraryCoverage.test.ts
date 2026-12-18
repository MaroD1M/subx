import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  buildLibraryCoverage,
  clearEmbeddedSubtitleCache,
  clearLibraryCoverageCache,
  deriveCoverageStatus,
  deriveSeriesKey,
  deriveSeriesLabel,
  deriveSeriesTitle,
  clearCoveragePersistenceState,
  resetCoveragePersistenceMemoryForTests,
  getCachedLibraryCoverage,
  getCoverageIndexSummary,
  getCoveragePersistenceStatus,
  normalizeCoverageLanguage,
  normalizeCoverageTargetLanguage,
  scanLibraryCoverage,
  updateCoverageIndexForTask
} from '../libraryCoverage'

const CHINESE_SRT = `1
00:00:01,000 --> 00:00:03,000
这是中文字幕，用于测试内容识别。

2
00:00:04,000 --> 00:00:06,000
我们继续验证简体与繁体字幕。
`

const ENGLISH_SRT = `1
00:00:01,000 --> 00:00:03,000
This is an English subtitle for testing.

2
00:00:04,000 --> 00:00:06,000
It should not count as Chinese coverage.
`

const mockState = vi.hoisted(() => ({
  rootPath: '',
  targetLanguage: 'zh-CN',
  files: [] as Array<{
    name: string
    path: string
    isDir: false
    rootId: string
    rootName: string
    size: number
  }>,
  tasks: [] as any[],
  coverageIndex: [] as any[],
  ignores: [] as any[],
  snapshots: new Map<string, any>(),
  embeddedTracks: {} as Record<string, any[]>,
  audioTracks: {} as Record<string, any[]>,
  coverageAudioDetectionEnabled: true,
  probeCalls: [] as string[],
  probeFailures: new Set<string>(),
  failIndexPersist: false,
  failSnapshotPersist: false,
  persistState: new Map<string, any>()
}))

vi.mock('../fileScan', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../fileScan')>()
  return {
    ...actual,
    scanMediaFolder: vi.fn(async (rootId: string) => ({
      rootId,
      rootName: 'Test Root',
      path: '',
      files: mockState.files,
      total: mockState.files.length,
      truncated: false
    }))
  }
})

vi.mock('../mediaRoots', () => ({
  getMediaRoot: vi.fn(async (rootId: string) => ({
    id: rootId,
    name: 'Test Root',
    path: mockState.rootPath,
    enabled: true,
    order: 0,
    isDefault: true
  }))
}))

vi.mock('../config', () => ({
  ConfigService: {
    getConfig: vi.fn(async () => ({
      targetLanguage: mockState.targetLanguage,
      coverageAudioDetectionEnabled: mockState.coverageAudioDetectionEnabled
    }))
  }
}))

vi.mock('../db', () => {
  const snapshotKey = (rootId: unknown, targetLanguage: unknown, includeEmbedded: unknown) => (
    `${String(rootId)}\u0000${String(targetLanguage)}\u0000${Number(includeEmbedded) ? 1 : 0}`
  )
  return {
    useDb: vi.fn(() => ({
      exec: vi.fn((sql: string) => {
        if (mockState.failIndexPersist && /^\s*BEGIN\b/i.test(String(sql))) {
          throw new Error('index write failed')
        }
      }),
      prepare: vi.fn((sql: string) => {
        const text = String(sql).replace(/\s+/g, ' ').trim()
        return {
          all: (...params: any[]) => {
            if (/FROM tasks\b/i.test(text)) return mockState.tasks
            if (/FROM library_coverage_ignores/i.test(text)) {
              if (!/WHERE root_id = \?/i.test(text)) {
                const [targetLanguage] = params
                return mockState.ignores.filter(row => (
                  row.target_language === '*' || row.target_language === targetLanguage
                ))
              }
              const [rootId, targetLanguage] = params
              return mockState.ignores.filter(row => (
                row.root_id === rootId
                && (!targetLanguage || row.target_language === targetLanguage || row.target_language === '*')
              ))
            }
            if (/FROM coverage_snapshots/i.test(text)) {
              const [rootId, targetLanguage] = params
              return Array.from(mockState.snapshots.values()).filter(row => (
                row.root_id === rootId && row.target_language === targetLanguage
              ))
            }
            if (/FROM library_coverage_index/i.test(text)) {
              if (/SELECT status, COUNT\(\*\) AS count/i.test(text)) {
                const [targetLanguage] = params
                const rows = mockState.coverageIndex.filter(row => (
                  !targetLanguage || row.target_language === targetLanguage
                ))
                const counts = new Map<string, number>()
                for (const row of rows) counts.set(String(row.status), (counts.get(String(row.status)) || 0) + 1)
                return Array.from(counts.entries()).map(([status, count]) => ({ status, count }))
              }
              if (/SELECT root_id, path FROM library_coverage_index/i.test(text)) {
                const [targetLanguage] = params
                return mockState.coverageIndex.filter(row => (
                  row.target_language === targetLanguage && row.status === 'missing'
                ))
              }
              const [rootId, targetLanguage] = params
              return mockState.coverageIndex.filter(row => (
                row.root_id === rootId && row.target_language === targetLanguage
              ))
            }
            if (/FROM coverage_persist_state/i.test(text)) {
              return Array.from(mockState.persistState.values())
            }
            return []
          },
          get: (...params: any[]) => {
            if (/FROM tasks\b/i.test(text)) {
              return mockState.tasks.find(row => row.task_id === params[0])
            }
            if (/FROM coverage_snapshots/i.test(text)) {
              const [rootId, targetLanguage, includeEmbedded] = params
              return mockState.snapshots.get(snapshotKey(rootId, targetLanguage, includeEmbedded))
            }
            if (/FROM coverage_persist_state/i.test(text)) {
              const [rootId, targetLanguage] = params
              return mockState.persistState.get(`${String(rootId)}\u0000${String(targetLanguage)}`)
            }
            if (/SELECT audio_language FROM library_coverage_index/i.test(text)) {
              const [rootId, targetLanguage, path] = params
              return mockState.coverageIndex.find(row => (
                row.root_id === rootId && row.target_language === targetLanguage && row.path === path
              ))
            }
            return undefined
          },
          run: (...params: any[]) => {
            if (/UPDATE coverage_snapshots/i.test(text)) {
              const [resultJson, rootId, targetLanguage, includeEmbedded] = params
              const key = snapshotKey(rootId, targetLanguage, includeEmbedded)
              const existing = mockState.snapshots.get(key)
              if (existing) existing.result_json = resultJson
              return { changes: existing ? 1 : 0 }
            }
            if (/DELETE FROM library_coverage_index/i.test(text)) {
              const [rootId, targetLanguage] = params
              mockState.coverageIndex = mockState.coverageIndex.filter(row => (
                !(row.root_id === rootId && row.target_language === targetLanguage)
              ))
              return { changes: 1 }
            }
            if (/INSERT INTO library_coverage_index/i.test(text)) {
              const [
                root_id, target_language, path, status, task_id, task_status, subtitle_path,
                subtitle_source, matched_language, embedded_track_title, file_mtime, scanned_at,
                subtitle_match_source, audio_language, audio_track_title
              ] = params
              const row = {
                root_id, target_language, path, status, task_id, task_status, subtitle_path,
                subtitle_source, matched_language, embedded_track_title, file_mtime, scanned_at,
                subtitle_match_source, audio_language, audio_track_title
              }
              const index = mockState.coverageIndex.findIndex(item => (
                item.root_id === root_id
                && item.target_language === target_language
                && item.path === path
              ))
              if (index >= 0) mockState.coverageIndex[index] = row
              else mockState.coverageIndex.push(row)
              return { changes: 1 }
            }
            if (/INSERT INTO coverage_persist_state/i.test(text)) {
              const [
                root_id, target_language, last_success_at, last_error_at, last_error,
                last_error_targets, last_outcome
              ] = params
              mockState.persistState.set(`${String(root_id)}\u0000${String(target_language)}`, {
                root_id, target_language, last_success_at, last_error_at, last_error,
                last_error_targets, last_outcome
              })
              return { changes: 1 }
            }
            if (/DELETE FROM coverage_persist_state/i.test(text)) {
              mockState.persistState.clear()
              return { changes: 1 }
            }
            if (/INSERT INTO coverage_snapshots/i.test(text)) {
              if (mockState.failSnapshotPersist) throw new Error('snapshot write failed')
              const [root_id, target_language, include_embedded, scanned_at, truncated, result_json] = params
              mockState.snapshots.set(snapshotKey(root_id, target_language, include_embedded), {
                root_id,
                target_language,
                include_embedded,
                scanned_at,
                truncated,
                result_json
              })
              return { changes: 1 }
            }
            return { changes: 0 }
          }
        }
      })
    }))
  }
})

vi.mock('../video', () => ({
  VideoService: {
    probeMedia: vi.fn(async (filePath: string) => {
      mockState.probeCalls.push(filePath)
      if (mockState.probeFailures.has(filePath)) throw new Error('ffprobe failed')
      return {
        duration: 0,
        width: 0,
        height: 0,
        fps: 0,
        subtitleTracks: mockState.embeddedTracks[filePath] || [],
        audioTracks: mockState.audioTracks[filePath] || []
      }
    })
  }
}))

let workDir = ''

function videoEntry(path: string) {
  return {
    name: path.split('/').pop() || path,
    path,
    isDir: false as const,
    rootId: 'root-1',
    rootName: 'Test Root',
    size: 100
  }
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'subx-coverage-'))
})

beforeEach(() => {
  mockState.rootPath = workDir
  mockState.targetLanguage = 'zh-CN'
  mockState.files = []
  mockState.tasks = []
  mockState.coverageIndex = []
  mockState.ignores = []
  mockState.snapshots.clear()
  mockState.embeddedTracks = {}
  mockState.audioTracks = {}
  mockState.coverageAudioDetectionEnabled = true
  mockState.probeCalls = []
  mockState.probeFailures = new Set()
  mockState.failIndexPersist = false
  mockState.failSnapshotPersist = false
  clearLibraryCoverageCache()
  clearEmbeddedSubtitleCache()
  clearCoveragePersistenceState()
  mockState.persistState.clear()
})

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true })
})

describe('deriveCoverageStatus', () => {
  it('maps missing tasks, subtitles and audio', () => {
    expect(deriveCoverageStatus(null, true)).toBe('done')
    expect(deriveCoverageStatus(undefined, false)).toBe('missing')
    expect(deriveCoverageStatus(undefined, false, true)).toBe('audio')
    expect(deriveCoverageStatus({ status: 'done' }, false, true)).toBe('audio')
  })

  it('maps done tasks based on subtitle presence', () => {
    expect(deriveCoverageStatus({ status: 'done' }, true)).toBe('done')
    expect(deriveCoverageStatus({ status: 'done' }, false)).toBe('missing')
    expect(deriveCoverageStatus('done', false)).toBe('missing')
  })

  it('maps review, processing and failed statuses', () => {
    expect(deriveCoverageStatus({ status: 'review' }, false)).toBe('review')
    for (const status of [
      'queued',
      'probing',
      'extracting',
      'extracting_audio',
      'transcribing',
      'ocr',
      'parsing',
      'translating',
      'exporting',
      'paused'
    ]) {
      expect(deriveCoverageStatus({ status }, false)).toBe('processing')
    }
    expect(deriveCoverageStatus({ status: 'error' }, true)).toBe('failed')
    expect(deriveCoverageStatus({ status: 'cancelled' }, true)).toBe('failed')
  })
})

describe('series derivation', () => {
  it('groups episodes in the same directory with one key', () => {
    const key = deriveSeriesKey('Shows/Demo Show/Demo.Show.S01E01.mkv')
    expect(deriveSeriesKey('Shows/Demo Show/Demo.Show.S01E02.mkv')).toBe(key)
    expect(deriveSeriesKey('Shows\\Demo Show\\Demo.Show.E03.mkv')).toBe(key)
    expect(deriveSeriesKey('Shows/Other Show/Demo.Show.S01E01.mkv')).not.toBe(key)
  })

  it('derives readable series labels', () => {
    expect(deriveSeriesTitle('Shows/Demo Show/Demo.Show.S01E01.mkv')).toBe('Demo Show')
    expect(deriveSeriesLabel('Shows/Demo Show/Demo.Show.S01E01.mkv')).toBe('Demo Show')
    expect(deriveSeriesLabel('Demo.Show.S01E01.mkv')).toBe('Demo Show')
    expect(deriveSeriesLabel('Shows/Demo Show/Season 1/Demo.Show.S01E01.mkv')).toBe('Demo Show')
  })
})

describe('buildLibraryCoverage', () => {
  it('detects subtitles, uses the latest task and includes task info', async () => {
    const directory = join(workDir, 'Shows', 'Demo Show')
    mkdirSync(join(directory, 'SubX'), { recursive: true })
    writeFileSync(join(directory, 'Demo.Show.S01E01.mkv'), '')
    writeFileSync(join(directory, 'Demo.Show.S01E01.srt'), CHINESE_SRT)
    writeFileSync(join(directory, 'Demo.Show.S01E02.mkv'), '')
    writeFileSync(join(directory, 'SubX', 'Demo.Show.S01E02.zh-CN.ass'), '')
    writeFileSync(join(directory, 'Demo.Show.S01E03.mkv'), '')

    mockState.files = [
      videoEntry('Shows/Demo Show/Demo.Show.S01E01.mkv'),
      videoEntry('Shows/Demo Show/Demo.Show.S01E02.mkv'),
      videoEntry('Shows/Demo Show/Demo.Show.S01E03.mkv')
    ]
    mockState.tasks = [
      {
        task_id: 'old',
        file_path: 'Shows/Demo Show/Demo.Show.S01E01.mkv',
        target_lang: 'zh-CN',
        status: 'error',
        created_at: '2024-01-01 00:00:00',
        updated_at: '2024-01-01 00:00:00'
      },
      {
        task_id: 'new',
        file_path: 'Shows/Demo Show/Demo.Show.S01E01.mkv',
        target_lang: 'zh-CN',
        status: 'done',
        created_at: '2024-02-01 00:00:00',
        updated_at: '2024-02-01 00:00:00'
      },
      {
        task_id: 'review-1',
        file_path: 'Shows/Demo Show/Demo.Show.S01E02.mkv',
        target_lang: 'zh-CN',
        status: 'review',
        created_at: '2024-02-02 00:00:00',
        updated_at: '2024-02-02 00:00:00'
      },
      {
        task_id: 'done-missing',
        file_path: 'Shows/Demo Show/Demo.Show.S01E03.mkv',
        target_lang: 'zh-CN',
        status: 'done',
        created_at: '2024-02-03 00:00:00',
        updated_at: '2024-02-03 00:00:00'
      }
    ]

    const result = await buildLibraryCoverage('root-1')

    expect(result.rootId).toBe('root-1')
    expect(result.rootName).toBe('Test Root')
    expect(result.targetLanguage).toBe('zh-CN')
    expect(result.scanned).toBe(3)
    expect(result.summary).toEqual({
      total: 3,
      done: 1,
      audio: 0,
      review: 1,
      processing: 0,
      failed: 0,
      missing: 1,
      ignored: 0
    })
    expect(result.series).toHaveLength(1)
    expect(result.series[0]!.seriesTitle).toBe('Demo Show')

    const [first, second, third] = result.files
    expect(first!.status).toBe('done')
    expect(first!.taskId).toBe('new')
    expect(first!.subtitlePath).toBe('Shows/Demo Show/Demo.Show.S01E01.srt')
    expect(second!.status).toBe('review')
    expect(second!.subtitlePath).toBe('Shows/Demo Show/SubX/Demo.Show.S01E02.zh-CN.ass')
    expect(third!.status).toBe('missing')
    expect(third!.taskId).toBe('done-missing')
    expect(third!.taskStatus).toBe('done')
    expect(third!.subtitlePath).toBeUndefined()
  })

  it('caches results and refreshes on request', async () => {
    const directory = join(workDir, 'Movies')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Example.Movie.mkv'), '')

    mockState.files = [videoEntry('Movies/Example.Movie.mkv')]

    const first = await buildLibraryCoverage('root-cache')
    expect(first.files[0]!.status).toBe('missing')

    mockState.tasks = [{
      task_id: 'review-cache',
      file_path: 'Movies/Example.Movie.mkv',
      target_lang: 'zh-CN',
      status: 'review',
      created_at: '2024-03-01 00:00:00',
      updated_at: '2024-03-01 00:00:00'
    }]

    const cached = await buildLibraryCoverage('root-cache')
    expect(cached.files[0]!.status).toBe('review')
    expect(cached.files[0]!.taskId).toBe('review-cache')

    const refreshed = await buildLibraryCoverage('root-cache', { refresh: true })
    expect(refreshed.files[0]!.status).toBe('review')
    expect(refreshed.files[0]!.taskId).toBe('review-cache')
  })

  it('uses the configured target language when none is provided', async () => {
    const directory = join(workDir, 'Shows', 'Other Show')
    mkdirSync(join(directory, 'SubX'), { recursive: true })
    writeFileSync(join(directory, 'Other.Show.E01.mkv'), '')
    writeFileSync(join(directory, 'SubX', 'Other.Show.E01.ja.srt'), '')

    mockState.targetLanguage = 'ja'
    mockState.files = [videoEntry('Shows/Other Show/Other.Show.E01.mkv')]

    const result = await buildLibraryCoverage('root-lang')
    expect(result.targetLanguage).toBe('ja')
    expect(result.files[0]!.status).toBe('done')
  })

  it('detects same-directory language-tagged sidecars and prefers them over generic files', async () => {
    const directory = join(workDir, 'Sidecar Show')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Sidecar.Show.E01.mkv'), '')
    writeFileSync(join(directory, 'Sidecar.Show.E01.srt'), '')
    writeFileSync(join(directory, 'Sidecar.Show.E01.zh-CN.ass'), '')
    writeFileSync(join(directory, 'Sidecar.Show.E02.mkv'), '')
    writeFileSync(join(directory, 'Sidecar.Show.E02.zh_CN.srt'), '')

    mockState.files = [
      videoEntry('Sidecar Show/Sidecar.Show.E01.mkv'),
      videoEntry('Sidecar Show/Sidecar.Show.E02.mkv')
    ]

    const result = await buildLibraryCoverage('root-sidecar')
    expect(result.files[0]!.status).toBe('done')
    expect(result.files[0]!.subtitleSource).toBe('sidecar')
    expect(result.files[0]!.subtitlePath).toBe('Sidecar Show/Sidecar.Show.E01.zh-CN.ass')
    expect(result.files[0]!.matchedLanguage).toBe('zh-CN')
    expect(result.files[1]!.status).toBe('done')
    expect(result.files[1]!.subtitlePath).toBe('Sidecar Show/Sidecar.Show.E02.zh_CN.srt')
    expect(mockState.probeCalls).toHaveLength(0)
  })

  it('does not count forced sidecars as full coverage', async () => {
    const directory = join(workDir, 'Forced Sidecar')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Forced.Sidecar.E01.mkv'), '')
    writeFileSync(join(directory, 'Forced.Sidecar.E01.zh-CN.forced.ass'), '')

    mockState.files = [videoEntry('Forced Sidecar/Forced.Sidecar.E01.mkv')]

    const result = await buildLibraryCoverage('root-sidecar-forced')
    expect(result.files[0]!.status).toBe('missing')
    expect(result.files[0]!.subtitleSource).toBeUndefined()
    expect(mockState.probeCalls).toHaveLength(1)
  })

  it('detects language-tagged sidecars in the SubX directory', async () => {
    const directory = join(workDir, 'SubX Show')
    mkdirSync(join(directory, 'SubX'), { recursive: true })
    writeFileSync(join(directory, 'SubX.Show.E01.mkv'), '')
    writeFileSync(join(directory, 'SubX', 'SubX.Show.E01.zh-CN.ass'), '')

    mockState.files = [videoEntry('SubX Show/SubX.Show.E01.mkv')]

    const result = await buildLibraryCoverage('root-subx')
    expect(result.files[0]!.status).toBe('done')
    expect(result.files[0]!.subtitleSource).toBe('sidecar')
    expect(result.files[0]!.subtitlePath).toBe('SubX Show/SubX/SubX.Show.E01.zh-CN.ass')
    expect(mockState.probeCalls).toHaveLength(0)
  })

  it('detects normalized embedded Simplified Chinese tracks', async () => {
    const directory = join(workDir, 'Embedded Show')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Embedded.Show.E01.mkv'), '')

    mockState.files = [videoEntry('Embedded Show/Embedded.Show.E01.mkv')]
    mockState.embeddedTracks['Embedded Show/Embedded.Show.E01.mkv'] = [
      { index: 2, codec: 'subrip', language: 'chi', title: 'Simplified', isForced: false }
    ]

    const result = await buildLibraryCoverage('root-embedded-zh')
    expect(result.files[0]!.status).toBe('done')
    expect(result.files[0]!.subtitleSource).toBe('embedded')
    expect(result.files[0]!.matchedLanguage).toBe('zh-CN')
    expect(result.files[0]!.embeddedTrackTitle).toBe('Simplified')
    expect(result.files[0]!.subtitlePath).toBeUndefined()
    expect(mockState.probeCalls).toEqual(['Embedded Show/Embedded.Show.E01.mkv'])
  })

  it('counts embedded Traditional Chinese tracks for a Simplified target as Chinese coverage', async () => {
    const directory = join(workDir, 'Embedded Traditional')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Embedded.Traditional.E01.mkv'), '')

    mockState.files = [videoEntry('Embedded Traditional/Embedded.Traditional.E01.mkv')]
    mockState.embeddedTracks['Embedded Traditional/Embedded.Traditional.E01.mkv'] = [
      { index: 3, codec: 'ass', language: 'chi', title: 'Traditional', isForced: false }
    ]

    const result = await buildLibraryCoverage('root-embedded-zh-tw')
    expect(result.files[0]!.status).toBe('done')
    expect(result.files[0]!.subtitleSource).toBe('embedded')
    expect(result.files[0]!.matchedLanguage).toBe('zh-TW')
  })

  it('does not count forced-only embedded tracks as coverage', async () => {
    const directory = join(workDir, 'Embedded Forced')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Embedded.Forced.E01.mkv'), '')

    mockState.files = [videoEntry('Embedded Forced/Embedded.Forced.E01.mkv')]
    mockState.embeddedTracks['Embedded Forced/Embedded.Forced.E01.mkv'] = [
      { index: 4, codec: 'subrip', language: 'chi', title: 'Simplified', isForced: true }
    ]

    const result = await buildLibraryCoverage('root-embedded-forced')
    expect(result.files[0]!.status).toBe('missing')
    expect(result.files[0]!.subtitleSource).toBeUndefined()
  })

  it('skips embedded probing when includeEmbedded is false and audio detection is off', async () => {
    mockState.coverageAudioDetectionEnabled = false
    const directory = join(workDir, 'Embedded Disabled')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Embedded.Disabled.E01.mkv'), '')

    mockState.files = [videoEntry('Embedded Disabled/Embedded.Disabled.E01.mkv')]
    mockState.embeddedTracks['Embedded Disabled/Embedded.Disabled.E01.mkv'] = [
      { index: 1, codec: 'subrip', language: 'chi', title: 'Simplified', isForced: false }
    ]

    const result = await buildLibraryCoverage('root-embedded-disabled', { includeEmbedded: false })
    expect(result.files[0]!.status).toBe('missing')
    expect(result.files[0]!.subtitleSource).toBeUndefined()
    expect(mockState.probeCalls).toHaveLength(0)
  })

  it('treats ffprobe failures as no embedded target', async () => {
    const directory = join(workDir, 'Embedded Failure')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Embedded.Failure.E01.mkv'), '')

    mockState.files = [videoEntry('Embedded Failure/Embedded.Failure.E01.mkv')]
    mockState.probeFailures.add('Embedded Failure/Embedded.Failure.E01.mkv')

    const result = await buildLibraryCoverage('root-embedded-failure')
    expect(result.files[0]!.status).toBe('missing')
    expect(result.files[0]!.subtitleSource).toBeUndefined()
  })
})

describe('Chinese aliases, content validation and audio coverage', () => {
  it('recognizes zhs and zht sidecar aliases', async () => {
    const directory = join(workDir, 'Alias Show')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Alias.Show.E01.mkv'), '')
    writeFileSync(join(directory, 'Alias.Show.E01.zhs.srt'), CHINESE_SRT)
    writeFileSync(join(directory, 'Alias.Show.E02.mkv'), '')
    writeFileSync(join(directory, 'Alias.Show.E02.zht.srt'), '這是繁體中文字幕，用於測試內容識別。')

    mockState.files = [
      videoEntry('Alias Show/Alias.Show.E01.mkv'),
      videoEntry('Alias Show/Alias.Show.E02.mkv')
    ]

    const result = await buildLibraryCoverage('root-alias')
    expect(result.files[0]!.status).toBe('done')
    expect(result.files[0]!.matchedLanguage).toBe('zh-CN')
    expect(result.files[1]!.status).toBe('done')
    expect(result.files[1]!.matchedLanguage).toBe('zh-TW')
  })

  it('validates generic sidecar content instead of assuming Chinese', async () => {
    const directory = join(workDir, 'Generic Sidecar')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Generic.English.mkv'), '')
    writeFileSync(join(directory, 'Generic.English.srt'), ENGLISH_SRT)
    writeFileSync(join(directory, 'Generic.Chinese.mkv'), '')
    writeFileSync(join(directory, 'Generic.Chinese.srt'), CHINESE_SRT)

    mockState.files = [
      videoEntry('Generic Sidecar/Generic.English.mkv'),
      videoEntry('Generic Sidecar/Generic.Chinese.mkv')
    ]

    const result = await buildLibraryCoverage('root-generic-content')
    const english = result.files.find(file => file.path.includes('English'))!
    const chinese = result.files.find(file => file.path.includes('Chinese'))!
    expect(english.status).toBe('missing')
    expect(english.subtitleSource).toBeUndefined()
    expect(chinese.status).toBe('done')
    expect(chinese.subtitleSource).toBe('sidecar')
    expect(chinese.matchedLanguage).toBe('zh-CN')
  })

  it('marks files with Chinese audio as audio instead of missing', async () => {
    const directory = join(workDir, 'Audio Only')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Audio.Only.E01.mkv'), '')
    const path = 'Audio Only/Audio.Only.E01.mkv'
    mockState.files = [videoEntry(path)]
    mockState.audioTracks[path] = [
      { index: 2, codec: 'aac', language: 'chi', title: '国语', channels: 2 }
    ]

    const result = await buildLibraryCoverage('root-audio-only')
    expect(result.files[0]!.status).toBe('audio')
    expect(result.files[0]!.audioLanguage).toBe('zh-CN')
    expect(result.files[0]!.audioTrackTitle).toBe('国语')
    expect(result.summary).toMatchObject({ total: 1, audio: 1, missing: 0 })
    expect(mockState.probeCalls).toHaveLength(1)
  })

  it('skips audio probing when audio detection is disabled', async () => {
    mockState.coverageAudioDetectionEnabled = false
    const directory = join(workDir, 'Audio Disabled')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Audio.Disabled.E01.mkv'), '')
    const path = 'Audio Disabled/Audio.Disabled.E01.mkv'
    mockState.files = [videoEntry(path)]
    mockState.audioTracks[path] = [
      { index: 2, codec: 'aac', language: 'chi', title: '国语', channels: 2 }
    ]

    const result = await buildLibraryCoverage('root-audio-disabled', { includeEmbedded: false })
    expect(result.files[0]!.status).toBe('missing')
    expect(mockState.probeCalls).toHaveLength(0)
  })

  it('does not probe audio when a target subtitle already exists', async () => {
    const directory = join(workDir, 'Subtitle Wins')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Subtitle.Wins.E01.mkv'), '')
    writeFileSync(join(directory, 'Subtitle.Wins.E01.zh-CN.srt'), CHINESE_SRT)
    const path = 'Subtitle Wins/Subtitle.Wins.E01.mkv'
    mockState.files = [videoEntry(path)]
    mockState.audioTracks[path] = [
      { index: 2, codec: 'aac', language: 'chi', title: '国语', channels: 2 }
    ]

    const result = await buildLibraryCoverage('root-subtitle-wins')
    expect(result.files[0]!.status).toBe('done')
    expect(mockState.probeCalls).toHaveLength(0)
  })
})

describe('coverage snapshot caching', () => {
  it('returns null before an explicit scan', async () => {
    mockState.files = [videoEntry('Movies/Unscanned.Movie.mkv')]

    await expect(getCachedLibraryCoverage('root-snapshot-none')).resolves.toBeNull()
  })

  it('reads files and hasCache after a scan', async () => {
    const directory = join(workDir, 'Movies')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Snapshot.Movie.mkv'), '')

    mockState.files = [videoEntry('Movies/Snapshot.Movie.mkv')]

    const scanned = await scanLibraryCoverage('root-snapshot')
    expect(scanned.hasCache).toBe(true)

    const cached = await getCachedLibraryCoverage('root-snapshot')
    expect(cached).not.toBeNull()
    expect(cached!.hasCache).toBe(true)
    expect(cached!.cachedAt).toBeTruthy()
    expect(cached!.files).toHaveLength(1)
    expect(cached!.files[0]!.path).toBe('Movies/Snapshot.Movie.mkv')
    expect(cached!.summary.total).toBe(1)
  })

  it('keeps snapshots separate for includeEmbedded variants', async () => {
    const directory = join(workDir, 'Embedded Snapshot')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Embedded.Snapshot.E01.mkv'), '')

    const path = 'Embedded Snapshot/Embedded.Snapshot.E01.mkv'
    mockState.files = [videoEntry(path)]
    mockState.embeddedTracks[path] = [
      { index: 1, codec: 'subrip', language: 'chi', title: 'Simplified', isForced: false }
    ]

    const withEmbedded = await scanLibraryCoverage('root-snapshot-embedded', { includeEmbedded: true })
    expect(withEmbedded.files[0]!.status).toBe('done')
    expect(withEmbedded.files[0]!.subtitleSource).toBe('embedded')

    const cachedWithEmbedded = await getCachedLibraryCoverage('root-snapshot-embedded', { includeEmbedded: true })
    expect(cachedWithEmbedded!.files[0]!.status).toBe('done')
    expect(cachedWithEmbedded!.files[0]!.subtitleSource).toBe('embedded')

    const withoutEmbedded = await scanLibraryCoverage('root-snapshot-embedded', {
      includeEmbedded: false,
      refresh: true
    })
    expect(withoutEmbedded.files[0]!.status).toBe('missing')

    const cachedWithoutEmbedded = await getCachedLibraryCoverage('root-snapshot-embedded', { includeEmbedded: false })
    expect(cachedWithoutEmbedded!.files[0]!.status).toBe('missing')

    const cachedWithEmbeddedAgain = await getCachedLibraryCoverage('root-snapshot-embedded', { includeEmbedded: true })
    expect(cachedWithEmbeddedAgain!.files[0]!.status).toBe('done')
    expect(cachedWithEmbeddedAgain!.files[0]!.subtitleSource).toBe('embedded')
    expect(mockState.snapshots.size).toBe(2)
  })

  it('overlays newer coverage index task status onto a cached snapshot', async () => {
    const directory = join(workDir, 'Movies')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Overlay.Movie.mkv'), '')

    const path = 'Movies/Overlay.Movie.mkv'
    mockState.files = [videoEntry(path)]

    const scanned = await scanLibraryCoverage('root-snapshot-overlay')
    expect(scanned.files[0]!.status).toBe('missing')

    const row = mockState.coverageIndex.find(item => (
      item.root_id === 'root-snapshot-overlay' && item.path === path
    ))
    expect(row).toBeTruthy()
    row.status = 'processing'
    row.task_id = 'task-new'
    row.task_status = 'transcribing'
    row.scanned_at = new Date(Date.now() + 1000).toISOString()

    const cached = await getCachedLibraryCoverage('root-snapshot-overlay')
    expect(cached!.files[0]!.status).toBe('processing')
    expect(cached!.files[0]!.taskId).toBe('task-new')
    expect(cached!.files[0]!.taskStatus).toBe('transcribing')
    expect(cached!.summary).toMatchObject({ total: 1, processing: 1, missing: 0 })
    expect(cached!.series[0]!.files[0]!.status).toBe('processing')

    row.task_status = 'error'
    const failed = await getCachedLibraryCoverage('root-snapshot-overlay')
    expect(failed!.files[0]!.status).toBe('failed')
  })

  it('overlays ignores without rewriting the coverage index and restores missing immediately', async () => {
    const directory = join(workDir, 'Ignored Movies')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Ignored.Movie.mkv'), '')

    const path = 'Ignored Movies/Ignored.Movie.mkv'
    mockState.files = [videoEntry(path)]

    const scanned = await scanLibraryCoverage('root-snapshot-ignored')
    expect(scanned.files[0]!.status).toBe('missing')
    expect(mockState.coverageIndex.find(row => row.path === path)!.status).toBe('missing')

    mockState.ignores.push({
      root_id: 'root-snapshot-ignored',
      target_language: 'zh-CN',
      path,
      reason: '不需要字幕',
      source: 'manual',
      created_at: '2026-01-01 00:00:00',
      updated_at: '2026-01-01 00:00:00'
    })

    const cached = await getCachedLibraryCoverage('root-snapshot-ignored')
    expect(cached!.files[0]!.status).toBe('ignored')
    expect(cached!.files[0]!.ignored).toBe(true)
    expect(cached!.files[0]!.ignoreReason).toBe('不需要字幕')
    expect(cached!.summary).toMatchObject({ total: 1, missing: 0, ignored: 1 })
    expect(mockState.coverageIndex.find(row => row.path === path)!.status).toBe('missing')

    mockState.ignores = []
    const restored = await getCachedLibraryCoverage('root-snapshot-ignored')
    expect(restored!.files[0]!.status).toBe('missing')
    expect(restored!.summary).toMatchObject({ total: 1, missing: 1, ignored: 0 })
  })

  it('does not leak embedded coverage across includeEmbedded variants', async () => {
    const directory = join(workDir, 'Variant Leak')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Variant.Leak.E01.mkv'), '')

    const path = 'Variant Leak/Variant.Leak.E01.mkv'
    mockState.files = [videoEntry(path)]
    mockState.embeddedTracks[path] = [
      { index: 1, codec: 'subrip', language: 'chi', title: 'Simplified', isForced: false }
    ]

    await scanLibraryCoverage('root-variant-leak', { includeEmbedded: true })
    await scanLibraryCoverage('root-variant-leak', { includeEmbedded: false, refresh: true })

    const row = mockState.coverageIndex.find(item => item.root_id === 'root-variant-leak' && item.path === path)
    expect(row).toBeTruthy()
    row.task_id = 'task-variant-leak'
    row.task_status = 'done'
    row.status = 'missing'

    const cachedWithEmbedded = await getCachedLibraryCoverage('root-variant-leak', { includeEmbedded: true })
    expect(cachedWithEmbedded!.files[0]!.status).toBe('done')
    expect(cachedWithEmbedded!.files[0]!.subtitleSource).toBe('embedded')
    expect(cachedWithEmbedded!.files[0]!.taskId).toBe('task-variant-leak')

    const cachedWithoutEmbedded = await getCachedLibraryCoverage('root-variant-leak', { includeEmbedded: false })
    expect(cachedWithoutEmbedded!.files[0]!.status).toBe('missing')
    expect(cachedWithoutEmbedded!.files[0]!.subtitleSource).toBeUndefined()
    expect(cachedWithoutEmbedded!.files[0]!.taskId).toBe('task-variant-leak')
  })
})

describe('task lifecycle coverage refresh', () => {
  it('marks processing on creation and writes the real subtitle path on completion', async () => {
    const path = 'Movies/Task.Movie.mkv'
    mockState.tasks = [{
      task_id: 'task-1',
      file_path: path,
      root_id: 'root-task',
      target_lang: 'zh',
      status: 'queued',
      created_at: '2026-05-01 00:00:00',
      updated_at: '2026-05-01 00:00:00'
    }]

    await updateCoverageIndexForTask('task-1')
    let row = mockState.coverageIndex.find(item => item.task_id === 'task-1')
    expect(row).toMatchObject({
      root_id: 'root-task',
      target_language: 'zh-CN',
      status: 'processing',
      task_status: 'queued'
    })

    const output = join(workDir, 'Movies', 'Task.Movie.zh-CN.srt')
    Object.assign(mockState.tasks[0]!, {
      status: 'done',
      output_path: output,
      updated_at: '2026-05-01 00:10:00'
    })
    await updateCoverageIndexForTask('task-1')

    row = mockState.coverageIndex.find(item => item.task_id === 'task-1')
    expect(row).toMatchObject({
      status: 'done',
      task_status: 'done',
      subtitle_path: 'Movies/Task.Movie.zh-CN.srt',
      subtitle_source: 'sidecar'
    })
  })

  it('overlays tasks created after a scan onto the cached snapshot', async () => {
    const directory = join(workDir, 'Movies')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Fresh.Task.Movie.mkv'), '')
    const path = 'Movies/Fresh.Task.Movie.mkv'
    mockState.files = [videoEntry(path)]

    await scanLibraryCoverage('root-fresh-task')
    mockState.tasks = [{
      task_id: 'fresh-task',
      file_path: path,
      root_id: 'root-fresh-task',
      target_lang: 'zh-CN',
      status: 'queued',
      created_at: '2026-05-02 00:00:00',
      updated_at: '2026-05-02 00:00:00'
    }]

    const cached = await getCachedLibraryCoverage('root-fresh-task')
    expect(cached!.files[0]).toMatchObject({
      status: 'processing',
      taskId: 'fresh-task',
      taskStatus: 'queued'
    })

    const output = join(directory, 'Fresh.Task.Movie.zh-CN.srt')
    Object.assign(mockState.tasks[0]!, {
      status: 'done',
      output_path: output,
      updated_at: '2026-05-02 00:10:00'
    })
    await updateCoverageIndexForTask('fresh-task')

    const completed = await getCachedLibraryCoverage('root-fresh-task')
    expect(completed!.files[0]).toMatchObject({
      status: 'done',
      subtitlePath: 'Movies/Fresh.Task.Movie.zh-CN.srt',
      subtitleSource: 'sidecar'
    })
  })
})

describe('coverage language and series normalization', () => {
  it('normalizes target language aliases consistently', () => {
    expect(normalizeCoverageTargetLanguage('zh_CN')).toBe('zh-CN')
    expect(normalizeCoverageTargetLanguage('zh-tw')).toBe('zh-TW')
    expect(normalizeCoverageTargetLanguage('eng')).toBe('en')
    expect(normalizeCoverageTargetLanguage('zh', 'en')).toBe('zh-CN')
  })

  it('recognizes language tags after bilingual and original role markers', () => {
    expect(normalizeCoverageLanguage('bilingual.zh-CN')).toBe('zh-CN')
    expect(normalizeCoverageLanguage('bilingual.en')).toBe('en')
    expect(normalizeCoverageLanguage('original.zh-CN')).toBe('zh-CN')
    expect(normalizeCoverageLanguage('original.jpn')).toBe('ja')
  })

  it('keeps season directories inside the same series key', () => {
    const first = deriveSeriesKey('Shows/Demo Show/Season 1/Demo.Show.S01E01.mkv', 'root-1')
    const second = deriveSeriesKey('Shows/Demo Show/Season 2/Demo.Show.S02E01.mkv', 'root-1')
    expect(first).toBe(second)
    expect(first).toContain('root-1')
  })
})

describe('coverage ignore statistics', () => {
  it('deduplicates exact and wildcard ignores and skips malformed rows', () => {
    mockState.coverageIndex = [
      { root_id: 'root-stats', target_language: 'zh-CN', path: 'Shows/A.mkv', status: 'missing' },
      { root_id: 'root-stats', target_language: 'zh-CN', path: 'Shows/B.mkv', status: 'missing' },
      { root_id: 'root-stats', target_language: 'zh-CN', path: 'Shows/C.mkv', status: 'missing' }
    ]
    mockState.ignores = [
      { root_id: 'root-stats', target_language: 'zh-CN', path: 'Shows/A.mkv', source: 'manual' },
      { root_id: 'root-stats', target_language: '*', path: 'Shows/A.mkv', source: 'manual' },
      { root_id: 'root-stats', target_language: '*', path: 'Shows/B.mkv', source: 'manual' },
      { root_id: 'root-stats', target_language: 'zh-CN', path: '/etc/passwd', source: 'manual' }
    ]

    const summary = getCoverageIndexSummary('zh_CN')
    expect(summary).toMatchObject({
      available: true,
      total: 3,
      missing: 1,
      ignored: 2
    })
  })
})

describe('coverage persistence observability', () => {
  it('returns scan results with warnings when index persistence fails and clears them after recovery', async () => {
    const directory = join(workDir, 'Persist Movies')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Persist.Movie.mkv'), '')
    mockState.files = [videoEntry('Persist Movies/Persist.Movie.mkv')]
    mockState.failIndexPersist = true

    const result = await scanLibraryCoverage('root-persist-index-fail', { refresh: true })
    expect(result.files).toHaveLength(1)
    expect(result.warnings).toEqual(expect.arrayContaining([expect.stringContaining('覆盖索引')]))

    const status = getCoveragePersistenceStatus()
    expect(status).toMatchObject({ root: 'root-persist-index-fail', language: 'zh-CN' })
    expect(status!.lastErrorAt).toBeTruthy()
    expect(status!.lastSuccessAt).toBeTruthy()
    expect(status!.lastError).toContain('index')

    const cached = await getCachedLibraryCoverage('root-persist-index-fail')
    expect(cached).not.toBeNull()
    expect(cached!.warnings).toEqual(expect.arrayContaining([expect.stringContaining('覆盖索引')]))

    mockState.failIndexPersist = false
    const recovered = await scanLibraryCoverage('root-persist-index-fail', { refresh: true })
    expect(recovered.warnings).toEqual([])

    const cachedAfterRecovery = await getCachedLibraryCoverage('root-persist-index-fail')
    expect(cachedAfterRecovery!.warnings).toEqual([])
  })

  it('persists coverage persistence state across memory reset', async () => {
    const directory = join(workDir, 'Persist Restart Movies')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Persist.Restart.Movie.mkv'), '')
    mockState.files = [videoEntry('Persist Restart Movies/Persist.Restart.Movie.mkv')]
    mockState.failIndexPersist = true
    await scanLibraryCoverage('root-persist-restart', { refresh: true })
    mockState.failIndexPersist = false

    resetCoveragePersistenceMemoryForTests()
    const status = getCoveragePersistenceStatus()
    expect(status).not.toBeNull()
    expect(status!.records).toEqual(expect.arrayContaining([
      expect.objectContaining({ root: 'root-persist-restart', language: 'zh-CN' })
    ]))
  })

  it('returns warnings when snapshot persistence fails while keeping scan results', async () => {
    const directory = join(workDir, 'Snapshot Persist Movies')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'Snapshot.Persist.Movie.mkv'), '')
    mockState.files = [videoEntry('Snapshot Persist Movies/Snapshot.Persist.Movie.mkv')]
    mockState.failSnapshotPersist = true

    const result = await scanLibraryCoverage('root-persist-snapshot-fail', { refresh: true })
    expect(result.files).toHaveLength(1)
    expect(result.warnings).toEqual(expect.arrayContaining([expect.stringContaining('覆盖快照')]))

    const status = getCoveragePersistenceStatus()
    expect(status).toMatchObject({ root: 'root-persist-snapshot-fail', language: 'zh-CN' })
    expect(status!.lastError).toContain('snapshot')

    mockState.failSnapshotPersist = false
    const recovered = await scanLibraryCoverage('root-persist-snapshot-fail', { refresh: true })
    expect(recovered.warnings).toEqual([])
  })
})
