import { describe, expect, it } from 'vitest'
import { buildReviewAnalytics, type ReviewAnalyticsEntry } from '../../shared/reviewAnalytics'
import { matchesReviewContentFilter } from '../../shared/reviewFilters'

const entries: ReviewAnalyticsEntry[] = [
  {
    subtitleId: 1,
    reviewStatus: 'translated',
    originalText: 'Hello',
    translatedText: 'Hello',
    finalText: 'Hello',
    reviewReasons: ['low_confidence'],
    qualityScore: 0.9,
    selected: true
  },
  {
    subtitleId: 2,
    reviewStatus: 'needs_review',
    originalText: 'World',
    translatedText: '',
    finalText: '',
    reviewReasons: [],
    qualityScore: null,
    selected: false
  },
  {
    subtitleId: 3,
    reviewStatus: 'accepted_same',
    originalText: 'Same',
    translatedText: 'Same',
    finalText: 'Same',
    reviewReasons: ['low_confidence', 'missing_term'],
    selected: false
  },
  {
    subtitleId: 4,
    reviewStatus: 'missing',
    originalText: 'Alpha beta gamma',
    translatedText: 'Alpha beta gamma',
    finalText: 'Alpha beta gamma',
    reviewReasons: [],
    selected: true,
    edited: true
  }
]

function build() {
  return buildReviewAnalytics(entries, 0.7, entry => entry.subtitleId === 2 || entry.subtitleId === 4)
}

describe('review analytics', () => {
  it('aggregates status and content counts', () => {
    const { stats } = build()

    expect(stats).toMatchObject({
      all: 4,
      needs_review: 2,
      translated: 1,
      accepted_same: 1,
      fallback_original: 0,
      missing: 1,
      edited: 1,
      empty: 1,
      same: 3,
      untranslated: 4,
      finalSame: 3,
      finalDiffers: 0,
      latinHeavy: 3,
      overlong: 0,
      needsAttention: 4
    })
  })

  it('aggregates review reasons per entry', () => {
    const { reasonCounts, byId } = build()

    expect(Object.fromEntries(reasonCounts)).toEqual({
      low_confidence: 2,
      missing_term: 1
    })
    expect(byId.get('3')?.reasons.has('low_confidence')).toBe(true)
    expect(byId.get('3')?.reasons.has('missing_term')).toBe(true)
    expect(byId.get('2')?.reasons.size).toBe(0)
  })

  it('collects dirty and selected entries using the provided predicate', () => {
    const { dirtyEntries, selectedEntries, byId } = build()

    expect(dirtyEntries.map(entry => entry.subtitleId)).toEqual([2, 4])
    expect(selectedEntries.map(entry => entry.subtitleId)).toEqual([1, 4])
    expect(byId.get('2')?.dirty).toBe(true)
    expect(byId.get('2')?.selected).toBe(false)
    expect(byId.get('1')?.dirty).toBe(false)
    expect(byId.get('1')?.selected).toBe(true)
  })

  it('matches shared content filters against the same entry signals', () => {
    const filterEntries: ReviewAnalyticsEntry[] = [
      { subtitleId: 'a', originalText: 'Hello', translatedText: '', finalText: '' },
      { subtitleId: 'b', originalText: 'Hello', translatedText: 'Hello', finalText: 'Hello' },
      { subtitleId: 'c', originalText: 'Hello', translatedText: '你好', finalText: '你好，世界' },
      { subtitleId: 'd', originalText: '你好', translatedText: 'Hello', finalText: 'Hello' }
    ]
    const ids = (filter: Parameters<typeof matchesReviewContentFilter>[1]) => filterEntries
      .filter(entry => matchesReviewContentFilter(entry, filter, { qualityThreshold: 0.7 }))
      .map(entry => entry.subtitleId)

    expect(ids('all')).toEqual(['a', 'b', 'c', 'd'])
    expect(ids('empty')).toEqual(['a'])
    expect(ids('same_as_source')).toEqual(['b'])
    expect(ids('untranslated')).toEqual(['a', 'b'])
    expect(ids('final_same_as_source')).toEqual(['b'])
    expect(ids('final_differs')).toEqual(['c'])
    expect(ids('latin_heavy')).toEqual(['b'])
    expect(ids('needs_attention')).toEqual(['a', 'b'])
  })
})
