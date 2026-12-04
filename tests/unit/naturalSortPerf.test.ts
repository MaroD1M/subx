import { describe, expect, it } from 'vitest'
import { naturalComparePath } from '../../shared/naturalSort'

const PATH_COUNT = 10_000
const BUDGET_MS = 1500

function buildMediaPaths(count: number): string[] {
  const shows = ['The Office', 'Breaking Bad', 'Show 2', 'Show 10', '进击的巨人', '海岸村恰恰恰']
  const extensions = ['mkv', 'mp4', 'avi']
  const paths: string[] = []
  for (let index = 0; index < count; index += 1) {
    const show = shows[index % shows.length]!
    const season = Math.floor(index / 200) % 20
    const episode = (index % 200) + 1
    const extension = extensions[index % extensions.length]!
    paths.push(
      `Media/${show}/Season ${season + 1}/S${String(season + 1).padStart(2, '0')}E${String(episode).padStart(2, '0')}.${extension}`
    )
  }
  return paths
}

describe('natural sort performance baseline', () => {
  it('sorts 10k realistic media paths within the baseline budget', () => {
    const paths = [
      ...buildMediaPaths(PATH_COUNT),
      'Media/The Office/Season 1/S01E2.mkv',
      'Media/The Office/Season 1/S01E10.mkv'
    ]
    expect(paths).toHaveLength(PATH_COUNT + 2)

    const started = performance.now()
    const sorted = [...paths].sort(naturalComparePath)
    const elapsed = performance.now() - started
    console.info(`[perf] naturalComparePath sort ${PATH_COUNT} paths: ${elapsed.toFixed(1)} ms`)

    expect(sorted).toHaveLength(PATH_COUNT + 2)
    for (let index = 1; index < sorted.length; index += 1) {
      expect(naturalComparePath(sorted[index - 1], sorted[index])).toBeLessThanOrEqual(0)
    }
    expect(sorted.indexOf('Media/The Office/Season 1/S01E2.mkv')).toBeLessThan(
      sorted.indexOf('Media/The Office/Season 1/S01E10.mkv')
    )
    expect(elapsed).toBeLessThan(BUDGET_MS)
  })
})
