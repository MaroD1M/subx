import { describe, expect, it } from 'vitest'
import {
  applyReviewSelectionClick,
  deselectReviewEntries,
  invertReviewEntrySelection,
  selectReviewEntries,
  selectReviewEntriesByStatus,
  type ReviewSelectionEntry
} from '../../app/composables/useReviewSelection'

function makeEntries(): ReviewSelectionEntry[] {
  return [
    { subtitleId: 1, reviewStatus: 'translated', selected: false },
    { subtitleId: 2, reviewStatus: 'needs_review', selected: false },
    { subtitleId: 3, reviewStatus: 'fallback_original', selected: false },
    { subtitleId: 4, reviewStatus: 'missing', selected: false },
    { subtitleId: 5, reviewStatus: 'accepted_same', selected: false }
  ]
}

describe('review selection helpers', () => {
  it('selects only the supplied visible entries', () => {
    const entries = makeEntries()
    selectReviewEntries([entries[1], entries[2]])

    expect(entries.map(entry => entry.selected)).toEqual([false, true, true, false, false])
  })

  it('inverts selection for the supplied entries and leaves hidden entries untouched', () => {
    const entries = makeEntries()
    invertReviewEntrySelection([entries[0], entries[2]])

    expect(entries.map(entry => entry.selected)).toEqual([true, false, true, false, false])
  })

  it('clears selection across every entry', () => {
    const entries = makeEntries()
    deselectReviewEntries(entries)

    expect(entries.every(entry => entry.selected === false)).toBe(true)
  })

  it('selects entries by needs-review status using the same status list semantics', () => {
    const entries = makeEntries()
    selectReviewEntriesByStatus(entries, ['needs_review', 'fallback_original', 'missing'])

    expect(entries.map(entry => entry.selected)).toEqual([false, true, true, true, false])
  })

  it('toggles a single entry and returns its index as the new anchor', () => {
    const entries = makeEntries()
    const nextAnchor = applyReviewSelectionClick(entries, entries[1], false, -1)

    expect(nextAnchor).toBe(1)
    expect(entries[1].selected).toBe(true)
    expect(entries.filter(entry => entry.selected)).toHaveLength(1)
  })

  it('shift-click selects the inclusive range from the anchor and keeps the anchor', () => {
    const entries = makeEntries()
    const nextAnchor = applyReviewSelectionClick(entries, entries[3], true, 1)

    expect(nextAnchor).toBe(1)
    expect(entries.map(entry => entry.selected)).toEqual([false, true, true, true, false])
  })

  it('shift-click toggles the inclusive range off when the clicked entry is selected', () => {
    const entries = makeEntries()
    entries[1]!.selected = true
    entries[2]!.selected = true
    entries[3]!.selected = true
    const nextAnchor = applyReviewSelectionClick(entries, entries[3]!, true, 1)

    expect(nextAnchor).toBe(1)
    expect(entries.map(entry => entry.selected)).toEqual([false, false, false, false, false])
  })

  it('shift-click without an anchor falls back to a single toggle', () => {
    const entries = makeEntries()
    const nextAnchor = applyReviewSelectionClick(entries, entries[4], true, -1)

    expect(nextAnchor).toBe(4)
    expect(entries[4].selected).toBe(true)
  })

  it('ignores entries that are not part of the full list', () => {
    const entries = makeEntries()
    const nextAnchor = applyReviewSelectionClick(entries, { subtitleId: 99, selected: false }, false, 2)

    expect(nextAnchor).toBe(2)
    expect(entries.every(entry => entry.selected === false)).toBe(true)
  })
})
