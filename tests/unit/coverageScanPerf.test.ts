import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { tmpdir } from 'os'
import {
  clearCoveragePersistenceState,
  clearEmbeddedSubtitleCache,
  clearLibraryCoverageCache,
  scanLibraryCoverage
} from '../../server/utils/libraryCoverage'

const VIDEO_COUNT = 1000
const BUDGET_MS = 10_000
const TEST_TIMEOUT_MS = 45_000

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
  probeCalls: [] as string[],
  embeddedTracks: {} as Record<string, any[]>,
  audioTracks: {} as Record<string, any[]>
}))

vi.mock('../../server/utils/fileScan', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/utils/fileScan')>()
  return {
    ...actual,
    scanMediaFolder: vi.fn(async (rootId: string) => ({
      rootId,
      rootName: 'Perf Root',
      path: '',
      files: mockState.files,
      total: mockState.files.length,
      truncated: false
    }))
  }
})

vi.mock('../../server/utils/mediaRoots', () => ({
  getMediaRoot: vi.fn(async (rootId: string) => ({
    id: rootId,
    name: 'Perf Root',
    path: mockState.rootPath,
    enabled: true,
    order: 0,
    isDefault: true
  }))
}))

vi.mock('../../server/utils/config', () => ({
  ConfigService: {
    getConfig: vi.fn(async () => ({
      targetLanguage: mockState.targetLanguage,
      coverageAudioDetectionEnabled: true
    }))
  }
}))

vi.mock('../../server/utils/video', () => ({
  VideoService: {
    probeMedia: vi.fn(async (filePath: string) => {
      mockState.probeCalls.push(filePath)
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

vi.mock('../../server/utils/db', () => ({
  useDb: vi.fn(() => ({
    exec: vi.fn(),
    prepare: vi.fn(() => ({
      all: () => [],
      get: () => undefined,
      run: () => ({ changes: 0 })
    }))
  }))
}))

let workDir = ''

function videoPath(index: number) {
  const series = Math.floor(index / 50)
  const episode = (index % 50) + 1
  return `Shows/Series ${String(series).padStart(2, '0')}/S01E${String(episode).padStart(3, '0')}.mkv`
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'subx-coverage-perf-'))
  mockState.rootPath = workDir
  mockState.files = []
  for (let index = 0; index < VIDEO_COUNT; index += 1) {
    const path = videoPath(index)
    const absolutePath = join(workDir, path)
    mkdirSync(dirname(absolutePath), { recursive: true })
    writeFileSync(absolutePath, '')
    mockState.files.push({
      name: path.split('/').pop() || path,
      path,
      isDir: false,
      rootId: 'root-perf',
      rootName: 'Perf Root',
      size: 0
    })
  }
})

beforeEach(() => {
  mockState.targetLanguage = 'zh-CN'
  mockState.probeCalls = []
  clearLibraryCoverageCache()
  clearEmbeddedSubtitleCache()
  clearCoveragePersistenceState()
})

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true })
})

describe('coverage scan performance baseline', () => {
  it('scans 1000 videos without sidecars within the baseline budget', async () => {
    const started = performance.now()
    const result = await scanLibraryCoverage('root-perf', { refresh: true })
    const elapsed = performance.now() - started
    console.info(`[perf] scanLibraryCoverage ${VIDEO_COUNT} videos: ${elapsed.toFixed(1)} ms`)

    expect(result.scanned).toBe(VIDEO_COUNT)
    expect(result.files).toHaveLength(VIDEO_COUNT)
    expect(result.summary.total).toBe(VIDEO_COUNT)
    expect(result.summary.missing).toBe(VIDEO_COUNT)
    expect(new Set(result.files.map(file => file.path)).size).toBe(VIDEO_COUNT)
    expect(mockState.probeCalls).toHaveLength(VIDEO_COUNT)
    expect(elapsed).toBeLessThan(BUDGET_MS)
  }, TEST_TIMEOUT_MS)
})
