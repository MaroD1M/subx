import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  ignores: [] as any[],
  policies: [] as any[],
  coverage: null as any,
  createdTasks: [] as any[]
}))

vi.mock('../db', () => {
  function upsertIgnore(params: any[]) {
    const [root_id, target_language, path, reason, source, file_size, file_mtime] = params
    const existing = mockState.ignores.find(row => (
      row.root_id === root_id && row.target_language === target_language && row.path === path
    ))
    const now = new Date().toISOString()
    if (existing) {
      Object.assign(existing, { reason, source, file_size, file_mtime, updated_at: now })
      return
    }
    mockState.ignores.push({
      root_id,
      target_language,
      path,
      reason,
      source,
      file_size,
      file_mtime,
      created_at: now,
      updated_at: now
    })
  }

  return {
    useDb: vi.fn(() => ({
      exec: vi.fn(() => {}),
      prepare: vi.fn((sql: string) => {
        const text = String(sql).replace(/\s+/g, ' ').trim()
        return {
          all: (...params: any[]) => {
            if (/FROM library_coverage_ignores/i.test(text)) {
              const [rootId, language] = params
              return mockState.ignores.filter(row => (
                row.root_id === rootId
                && (!language || row.target_language === language || row.target_language === '*')
              ))
            }
            if (/FROM coverage_auto_fill_policies/i.test(text)) return [...mockState.policies]
            return []
          },
          get: (...params: any[]) => {
            if (/FROM coverage_auto_fill_policies/i.test(text)) {
              return mockState.policies.find(row => row.root_id === params[0])
            }
            return undefined
          },
          run: (...params: any[]) => {
            if (/INSERT INTO library_coverage_ignores/i.test(text)) {
              upsertIgnore(params)
              return { changes: 1 }
            }
            if (/DELETE FROM library_coverage_ignores/i.test(text)) {
              const [rootId, language, ...paths] = params
              const before = mockState.ignores.length
              if (/target_language = \?/i.test(text) && /path IN/i.test(text)) {
                mockState.ignores = mockState.ignores.filter(row => !(
                  row.root_id === rootId && row.target_language === language && paths.includes(row.path)
                ))
              } else if (/target_language = \?/i.test(text)) {
                mockState.ignores = mockState.ignores.filter(row => !(
                  row.root_id === rootId && row.target_language === language
                ))
              } else {
                mockState.ignores = mockState.ignores.filter(row => row.root_id !== rootId)
              }
              return { changes: before - mockState.ignores.length }
            }
            if (/UPDATE coverage_auto_fill_policies/i.test(text)) return { changes: 1 }
            return { changes: 0 }
          }
        }
      })
    }))
  }
})

vi.mock('../libraryCoverage', () => ({
  scanLibraryCoverage: vi.fn(async () => mockState.coverage),
  updateCoverageIndexForTask: vi.fn(async () => {}),
  normalizeCoverageTargetLanguage: vi.fn((value: unknown, fallback?: unknown) => {
    const raw = String(value || fallback || '').trim()
    if (!raw) return ''
    const token = raw.toLowerCase().replaceAll('_', '-')
    if (['zh', 'zho', 'chi', 'cmn', 'zh-cn', 'chs'].includes(token)) return 'zh-CN'
    if (['zh-tw', 'zh-hk', 'zh-hant', 'cht'].includes(token)) return 'zh-TW'
    if (['en', 'eng'].includes(token)) return 'en'
    return token
  })
}))

vi.mock('../mediaRoots', () => ({
  getMediaRoot: vi.fn(async (rootId: string) => ({
    id: rootId,
    name: 'Offline Root',
    path: '/mnt/offline-library',
    enabled: true,
    order: 0,
    isDefault: true
  }))
}))

vi.mock('../task', () => ({
  globalTaskQueue: { add: vi.fn(async () => {}) },
  TaskService: {
    createTask: vi.fn(async (input: any) => {
      mockState.createdTasks.push(input)
    })
  }
}))

vi.mock('../cost', () => ({
  CostService: {
    checkBudget: vi.fn(async () => ({ allowed: true })),
    summary: vi.fn(async () => ({ taskCount: 0, spentUsd: 0 }))
  }
}))

vi.mock('../metadata', () => ({
  MetadataService: { enrich: vi.fn(async () => null) }
}))

vi.mock('../series', () => ({
  seriesKeyFromPath: vi.fn((path: string) => path),
  SeriesService: { updateFromTask: vi.fn() }
}))

vi.mock('../config', () => ({
  ConfigService: {
    getConfig: vi.fn(async () => ({
      defaultModel: 'test-model',
      outputMode: 'bilingual',
      stylePreset: 'default',
      subtitleFormat: 'srt',
      subtitleStylePreset: 'default',
      translationMode: 'non_stream',
      metadataEnabled: false,
      metadataAutoSearchEnabled: false
    }))
  }
}))

import { CoverageAutoFillService } from '../coverageAutoFill'
import {
  listCoverageIgnores,
  normalizeCoverageIgnorePath,
  overlayCoverageIgnores,
  planCoverageIgnoreCleanup,
  removeCoverageIgnores,
  upsertCoverageIgnores,
  validateCoverageIgnorePath
} from '../coverageIgnores'

function coverageResult(files: any[]) {
  return {
    rootId: 'root-ignore',
    rootName: 'Test Root',
    targetLanguage: 'zh-CN',
    scanned: files.length,
    truncated: false,
    cachedAt: new Date().toISOString(),
    hasCache: true,
    summary: {
      total: files.length,
      done: files.filter(file => file.status === 'done').length,
      audio: files.filter(file => file.status === 'audio').length,
      review: files.filter(file => file.status === 'review').length,
      processing: files.filter(file => file.status === 'processing').length,
      failed: files.filter(file => file.status === 'failed').length,
      missing: files.filter(file => file.status === 'missing').length,
      ignored: 0
    },
    series: [{ seriesKey: 'series', seriesTitle: 'Series', files }],
    files
  }
}

function file(path: string, status = 'missing', extra: Record<string, any> = {}) {
  return {
    path,
    name: path.split('/').pop() || path,
    rootId: 'root-ignore',
    seriesKey: 'series',
    seriesTitle: 'Series',
    status,
    targetLanguage: 'zh-CN',
    ...extra
  }
}

beforeEach(() => {
  mockState.ignores = []
  mockState.policies = []
  mockState.coverage = null
  mockState.createdTasks = []
})

describe('coverage ignores overlay', () => {
  it('turns missing into ignored, updates the summary, and restores missing after unignore', () => {
    upsertCoverageIgnores('root-ignore', 'zh-CN', [{ path: 'Shows/Show.S01E01.mkv', reason: '不需要字幕' }])
    const result = coverageResult([file('Shows/Show.S01E01.mkv')])

    const ignored = overlayCoverageIgnores(result)
    expect(ignored.files[0]!.status).toBe('ignored')
    expect(ignored.files[0]!.ignored).toBe(true)
    expect(ignored.files[0]!.ignoreReason).toBe('不需要字幕')
    expect(ignored.files[0]!.episodeKey).toBeDefined()
    expect(ignored.series[0]!.files[0]!.status).toBe('ignored')
    expect(ignored.summary).toMatchObject({ total: 1, missing: 0, ignored: 1 })

    removeCoverageIgnores('root-ignore', { targetLanguage: 'zh-CN', paths: ['Shows/Show.S01E01.mkv'] })
    const restored = overlayCoverageIgnores(result)
    expect(restored.files[0]!.status).toBe('missing')
    expect(restored.summary).toMatchObject({ total: 1, missing: 1, ignored: 0 })
  })

  it('does not overwrite done, review, processing or failed states', () => {
    const files = [
      file('Shows/Done.mkv', 'done'),
      file('Shows/Review.mkv', 'review'),
      file('Shows/Processing.mkv', 'processing'),
      file('Shows/Failed.mkv', 'failed')
    ]
    upsertCoverageIgnores('root-ignore', 'zh-CN', files.map(item => ({ path: item.path })))

    const result = overlayCoverageIgnores(coverageResult(files))
    expect(result.files.map(item => item.status)).toEqual(['done', 'review', 'processing', 'failed'])
    expect(result.files.every(item => item.ignored !== true)).toBe(true)
    expect(result.summary).toMatchObject({ total: 4, missing: 0, ignored: 0 })
  })

  it('applies a new ignore to an old snapshot result with exact-language priority', () => {
    const snapshot = coverageResult([file('Shows/Old.mkv')])
    upsertCoverageIgnores('root-ignore', '*', [{ path: 'Shows/Old.mkv', reason: 'all languages' }])
    upsertCoverageIgnores('root-ignore', 'zh-CN', [{ path: 'Shows/Old.mkv', reason: 'zh only' }])

    const overlaid = overlayCoverageIgnores(snapshot)
    expect(overlaid.files[0]!.status).toBe('ignored')
    expect(overlaid.files[0]!.ignoreReason).toBe('zh only')
  })
})

describe('coverage ignores storage', () => {
  it('upserts idempotently and isolates media roots', () => {
    upsertCoverageIgnores('root-ignore', 'zh-CN', [
      { path: './Shows/A.mkv', reason: 'first' },
      { path: 'Shows/B.mkv' }
    ])
    upsertCoverageIgnores('root-ignore', 'zh-CN', [
      { path: 'Shows/A.mkv', reason: 'updated' }
    ])
    upsertCoverageIgnores('root-other', 'zh-CN', [{ path: 'Shows/A.mkv' }])

    const own = listCoverageIgnores('root-ignore', 'zh-CN')
    expect(own).toHaveLength(2)
    expect(own.find(item => item.path === 'Shows/A.mkv')?.reason).toBe('updated')
    expect(listCoverageIgnores('root-other')).toHaveLength(1)
    expect(listCoverageIgnores('root-ignore', 'ja')).toHaveLength(0)
  })

  it('rejects absolute paths, parent traversal and empty paths', () => {
    expect(() => normalizeCoverageIgnorePath('../etc/passwd')).toThrow()
    expect(() => normalizeCoverageIgnorePath('/etc/passwd')).toThrow()
    expect(() => normalizeCoverageIgnorePath('C:\\media\\movie.mkv')).toThrow()
    expect(() => normalizeCoverageIgnorePath('   ')).toThrow()
    expect(normalizeCoverageIgnorePath('./Shows\\Movie.mkv')).toBe('Shows/Movie.mkv')
  })

  it('normalizes dot segments and validates offline roots lexically', () => {
    expect(() => normalizeCoverageIgnorePath('Shows/./Season 1/../Episode.mkv')).toThrow()
    expect(normalizeCoverageIgnorePath('Shows/./Episode.mkv')).toBe('Shows/Episode.mkv')
    expect(validateCoverageIgnorePath('/mnt/offline-library', './Shows/Episode.mkv')).toBe('Shows/Episode.mkv')
    expect(() => validateCoverageIgnorePath('/mnt/offline-library', '../outside.mkv')).toThrow()
  })

  it('skips malformed stored ignore rows without emptying the list', () => {
    mockState.ignores = [
      { root_id: 'root-ignore', target_language: 'zh-CN', path: 'Shows/Good.mkv', source: 'manual' },
      { root_id: 'root-ignore', target_language: 'zh-CN', path: '/etc/passwd', source: 'manual' },
      { root_id: 'root-ignore', target_language: 'zh-CN', path: '../escape.mkv', source: 'manual' }
    ]

    expect(listCoverageIgnores('root-ignore', 'zh_CN').map(item => item.path)).toEqual(['Shows/Good.mkv'])
  })

  it('stores and queries ignores with a canonical language', () => {
    upsertCoverageIgnores('root-ignore', 'zh_CN', [{ path: 'Shows/Lang.mkv' }])
    const items = listCoverageIgnores('root-ignore', 'zh')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ targetLanguage: 'zh-CN', path: 'Shows/Lang.mkv' })
  })

  it('plans cleanup for removed roots and path changes but not renames', () => {
    const previous = [
      { id: 'root-keep', name: 'Old Name', path: '/media/a' },
      { id: 'root-rename', name: 'Old Name', path: '/media/b' },
      { id: 'root-move', name: 'Library', path: '/media/c' },
      { id: 'root-remove', name: 'Removed', path: '/media/d' }
    ]
    const next = [
      { id: 'root-keep', name: 'Old Name', path: '/media/a' },
      { id: 'root-rename', name: 'New Name', path: '/media/b' },
      { id: 'root-move', name: 'Library', path: '/media/moved' }
    ]

    const plan = planCoverageIgnoreCleanup(previous, next)
    expect(plan.removedRootIds).toEqual(['root-remove'])
    expect(plan.pathChangedRootIds).toEqual(['root-move'])
    expect(plan.pathChangedRootIds).not.toContain('root-rename')
  })
})

describe('coverage auto-fill with ignores', () => {
  beforeEach(() => {
    mockState.policies = [{
      root_id: 'root-ignore',
      enabled: 0,
      target_language: 'zh-CN',
      schedule_type: 'daily',
      interval_hours: 24,
      daily_time: '03:00',
      run_window_start: '',
      run_window_end: '',
      max_tasks_per_run: 10,
      skip_recent_days: 0,
      include_embedded: 1,
      output_policy_json: '{}',
      last_run_status: 'idle'
    }]
    mockState.coverage = coverageResult([
      file('Shows/Missing.mkv', 'missing'),
      file('Shows/Ignored.mkv', 'ignored', { ignored: true })
    ])
  })

  it('excludes ignored files from dry-run even with force', async () => {
    const result = await CoverageAutoFillService.run('root-ignore', { dryRun: true, force: true })
    expect(result.candidates).toBe(1)
    expect(result.preview.map(item => item.path)).toEqual(['Shows/Missing.mkv'])
  })

  it('excludes ignored files from real runs even with force', async () => {
    const result = await CoverageAutoFillService.run('root-ignore', { force: true })
    expect(result.created).toBe(1)
    expect(mockState.createdTasks.map(task => task.filePath)).toEqual(['Shows/Missing.mkv'])
  })
})
