import { describe, expect, it } from 'vitest'
import { analyzeChineseSubtitleText } from '../../server/utils/subtitleLanguage'

const LINES = 25_000
const BUDGET_MS = 2500

function buildLargeSubtitleSample(lines: number): string {
  const cue = [
    '我们在这部电影里看到的并不是一个简单的故事，而是一段关于时间、记忆和选择的长久旅程。',
    '当所有的人都以为事情已经结束的时候，真正的变化才刚刚开始。',
    '请你仔细听我说，因为我们没有太多时间可以浪费了。',
    '这扇门后面藏着的东西，可能会改变我们接下来要做的一切决定。',
    '无论发生什么，我们都要一起面对，绝不能在这个时候放弃希望。'
  ]
  const chunks: string[] = []
  for (let index = 0; index < lines; index += 1) {
    const start = index * 2
    const end = start + 2
    chunks.push(
      `${index + 1}\n`,
      `${formatTimestamp(start)} --> ${formatTimestamp(end)}\n`,
      `${cue[index % cue.length]!}\n\n`
    )
  }
  return chunks.join('')
}

function formatTimestamp(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},000`
}

describe('subtitle language performance baseline', () => {
  it('analyzes a large simplified Chinese subtitle sample within the baseline budget', () => {
    const sample = buildLargeSubtitleSample(LINES)
    const sizeMb = Buffer.byteLength(sample, 'utf-8') / (1024 * 1024)
    expect(sizeMb).toBeGreaterThan(1)

    const started = performance.now()
    const result = analyzeChineseSubtitleText(sample)
    const elapsed = performance.now() - started
    console.info(
      `[perf] analyzeChineseSubtitleText ${LINES} lines / ${sizeMb.toFixed(2)} MB: ${elapsed.toFixed(1)} ms`
    )

    expect(result.isChinese).toBe(true)
    expect(result.variant).toBe('zh-CN')
    expect(result.cjkCount).toBeGreaterThan(LINES)
    expect(result.latinCount).toBe(0)
    expect(result.cjkRatio).toBe(1)
    expect(elapsed).toBeLessThan(BUDGET_MS)
  })
})
