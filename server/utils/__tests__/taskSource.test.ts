import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { isPathInside } from '../pathSafety'
import { findExternalSubtitle, resolveRealRootPath, selectTrackWithPreferredIndex } from '../taskSource'

const dirs: string[] = []

function makeRoot() {
  const dir = mkdtempSync(join(tmpdir(), 'subx-source-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('selectTrackWithPreferredIndex', () => {
  it('uses the explicitly requested index when it exists', () => {
    const tracks = [{ index: 0, language: 'en' }, { index: 2, language: 'zh' }]
    let fallbackCalls = 0
    const result = selectTrackWithPreferredIndex(tracks, 2, () => {
      fallbackCalls += 1
      return tracks[0]
    })

    expect(result.track?.index).toBe(2)
    expect(result.requestedMissing).toBe(false)
    expect(fallbackCalls).toBe(0)
  })

  it('falls back to the policy selection and flags the missing index', () => {
    const tracks = [{ index: 0, language: 'en' }, { index: 2, language: 'zh' }]
    const result = selectTrackWithPreferredIndex(tracks, 9, () => tracks[0])

    expect(result.track?.index).toBe(0)
    expect(result.requestedMissing).toBe(true)
  })
})

describe('resolveRealRootPath', () => {
  it('resolves a symlinked media root to its real path', () => {
    const parent = makeRoot()
    const target = join(parent, 'target')
    const link = join(parent, 'link')
    mkdirSync(target)
    symlinkSync(target, link, 'dir')

    expect(resolveRealRootPath(link)).toBe(realpathSync(target))
  })

  it('falls back to the original path when realpath fails', () => {
    const parent = makeRoot()
    const missing = join(parent, 'missing')
    expect(resolveRealRootPath(missing)).toBe(missing)
  })

  it('keeps output checks working for symlinked roots without allowing escapes', () => {
    const parent = makeRoot()
    const target = join(parent, 'target')
    const link = join(parent, 'link')
    mkdirSync(target)
    symlinkSync(target, link, 'dir')

    const resolvedRoot = resolveRealRootPath(link)
    const outputInside = join(realpathSync(target), 'Movie.zh.srt')
    const outputOutside = join(parent, 'outside', 'Movie.zh.srt')

    expect(isPathInside(resolvedRoot, outputInside)).toBe(true)
    expect(isPathInside(link, outputInside)).toBe(false)
    expect(isPathInside(resolvedRoot, outputOutside)).toBe(false)
  })
})

describe('findExternalSubtitle', () => {
  it('prefers a matching preferred language subtitle', () => {
    const root = makeRoot()
    writeFileSync(join(root, 'Movie.mkv'), '')
    writeFileSync(join(root, 'Movie.en.srt'), '')
    writeFileSync(join(root, 'Movie.zh.srt'), '')

    expect(findExternalSubtitle(join(root, 'Movie.mkv'), root, 'zh')).toBe('Movie.zh.srt')
  })

  it('falls back to format priority when language does not match', () => {
    const root = makeRoot()
    writeFileSync(join(root, 'Movie.mkv'), '')
    writeFileSync(join(root, 'Movie.ass'), '')
    writeFileSync(join(root, 'Movie.srt'), '')

    expect(findExternalSubtitle(join(root, 'Movie.mkv'), root, 'fr')).toBe('Movie.srt')
  })

  it('ignores unrelated, hidden and nested files', () => {
    const root = makeRoot()
    mkdirSync(join(root, 'Subs'))
    writeFileSync(join(root, 'Movie.mkv'), '')
    writeFileSync(join(root, '.Movie.srt'), '')
    writeFileSync(join(root, 'Other.srt'), '')
    writeFileSync(join(root, 'Subs', 'Movie.srt'), '')

    expect(findExternalSubtitle(join(root, 'Movie.mkv'), root)).toBeNull()
  })
})
