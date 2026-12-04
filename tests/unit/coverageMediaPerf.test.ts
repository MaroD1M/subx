import { describe, expect, it } from 'vitest'
import {
  normalizeCoverageLanguage,
  normalizeCoverageTargetLanguage
} from '../../server/utils/coverageMedia'

const TOKEN_COUNT = 100_000
const BUDGET_MS = 2500

const languageFixtures: Array<{ token: string, expected: string }> = [
  { token: 'zh-cn', expected: 'zh-CN' },
  { token: 'CHS', expected: 'zh-CN' },
  { token: '简体', expected: 'zh-CN' },
  { token: '简中', expected: 'zh-CN' },
  { token: 'zh-tw', expected: 'zh-TW' },
  { token: 'cht', expected: 'zh-TW' },
  { token: '繁體', expected: 'zh-TW' },
  { token: '繁中', expected: 'zh-TW' },
  { token: 'yue', expected: 'zh-yue' },
  { token: '粤语', expected: 'zh-yue' },
  { token: 'zh-hans', expected: 'zh-CN' },
  { token: 'zh-hant', expected: 'zh-TW' },
  { token: 'eng', expected: 'en' },
  { token: 'English', expected: 'en' },
  { token: 'jpn', expected: 'ja' },
  { token: 'Japanese', expected: 'ja' },
  { token: 'kor', expected: 'ko' },
  { token: 'fre', expected: 'fr' },
  { token: 'deu', expected: 'de' },
  { token: 'spa', expected: 'es' },
  { token: 'unknown-tag', expected: '' },
  { token: 'xx', expected: '' },
  { token: '', expected: '' }
]

const targetFixtures: Array<{ token: string, expected: string }> = [
  { token: 'zh', expected: 'zh-CN' },
  { token: 'zh-cn', expected: 'zh-CN' },
  { token: '繁體', expected: 'zh-TW' },
  { token: 'en', expected: 'en' },
  { token: 'unknown-tag', expected: 'unknown-tag' },
  { token: '', expected: '' }
]

describe('coverage media language performance baseline', () => {
  it('normalizes 100k language tokens within the baseline budget', () => {
    let languageMismatches = 0
    const counts = new Map<string, number>()

    const started = performance.now()
    for (let index = 0; index < TOKEN_COUNT; index += 1) {
      const fixture = languageFixtures[index % languageFixtures.length]!
      const result = normalizeCoverageLanguage(fixture.token)
      if (result !== fixture.expected) languageMismatches += 1
      counts.set(result, (counts.get(result) || 0) + 1)
    }
    const elapsed = performance.now() - started
    console.info(
      `[perf] normalizeCoverageLanguage ${TOKEN_COUNT} tokens: ${elapsed.toFixed(1)} ms`
    )

    expect(languageMismatches).toBe(0)
    expect(counts.get('zh-CN')).toBeGreaterThan(0)
    expect(counts.get('zh-TW')).toBeGreaterThan(0)
    expect(counts.get('zh-yue')).toBeGreaterThan(0)
    expect(counts.get('en')).toBeGreaterThan(0)
    expect(counts.get('')).toBeGreaterThan(0)
    expect(elapsed).toBeLessThan(BUDGET_MS)
  })

  it('normalizes 100k target languages within the baseline budget', () => {
    let targetMismatches = 0

    const started = performance.now()
    for (let index = 0; index < TOKEN_COUNT; index += 1) {
      const fixture = targetFixtures[index % targetFixtures.length]!
      if (normalizeCoverageTargetLanguage(fixture.token) !== fixture.expected) targetMismatches += 1
    }
    const elapsed = performance.now() - started
    console.info(
      `[perf] normalizeCoverageTargetLanguage ${TOKEN_COUNT} tokens: ${elapsed.toFixed(1)} ms`
    )

    expect(targetMismatches).toBe(0)
    expect(elapsed).toBeLessThan(BUDGET_MS)
  })

  it('normalizes English/Chinese aliases found in title tokens within the baseline budget', () => {
    const titles = ['Movie 简体', 'Show 繁體', 'Anime 粤语', 'Film English', 'Unknown 日本語']
    const expected = ['zh-CN', 'zh-TW', 'zh-yue', 'en', '']
    let mismatches = 0

    const started = performance.now()
    for (let index = 0; index < TOKEN_COUNT; index += 1) {
      const slot = index % titles.length
      if (normalizeCoverageLanguage(null, titles[slot]!) !== expected[slot]) mismatches += 1
    }
    const elapsed = performance.now() - started
    console.info(
      `[perf] normalizeCoverageLanguage title aliases ${TOKEN_COUNT} tokens: ${elapsed.toFixed(1)} ms`
    )

    expect(mismatches).toBe(0)
    expect(elapsed).toBeLessThan(BUDGET_MS)
  })
})
