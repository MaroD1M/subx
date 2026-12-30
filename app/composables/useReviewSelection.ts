import { ref, type Ref } from 'vue'

export interface ReviewSelectionEntry {
  subtitleId?: string | number
  reviewStatus?: string
  selected?: boolean
}

const defaultNeedsReviewStatuses = ['needs_review', 'fallback_original', 'missing']

export function selectReviewEntries(entries: ReviewSelectionEntry[]) {
  for (const entry of entries) entry.selected = true
}

export function deselectReviewEntries(entries: ReviewSelectionEntry[]) {
  for (const entry of entries) entry.selected = false
}

export function invertReviewEntrySelection(entries: ReviewSelectionEntry[]) {
  for (const entry of entries) entry.selected = !entry.selected
}

export function selectReviewEntriesByStatus(entries: ReviewSelectionEntry[], statuses: string[]) {
  for (const entry of entries) {
    entry.selected = statuses.includes(entry.reviewStatus as string)
  }
}

export function applyReviewSelectionClick(
  entries: ReviewSelectionEntry[],
  entry: ReviewSelectionEntry,
  shiftKey: boolean,
  anchorIndex: number
): number {
  const index = entries.indexOf(entry)
  if (index < 0) return anchorIndex

  if (shiftKey && anchorIndex >= 0) {
    const start = Math.min(anchorIndex, index)
    const end = Math.max(anchorIndex, index)
    const targetSelected = !entry.selected
    for (let i = start; i <= end; i++) {
      entries[i]!.selected = targetSelected
    }
    return anchorIndex
  }

  entry.selected = !entry.selected
  return index
}

interface UseReviewSelectionOptions {
  entries: Ref<ReviewSelectionEntry[]>
  filteredEntries: Ref<ReviewSelectionEntry[]>
  reviewStatuses?: string[]
}

export function useReviewSelection(options: UseReviewSelectionOptions) {
  const { entries, filteredEntries } = options
  const reviewStatuses = options.reviewStatuses || defaultNeedsReviewStatuses
  const lastClickedIndex = ref(-1)

  function selectVisible() {
    selectReviewEntries(filteredEntries.value)
  }

  function selectNeedsReview() {
    selectReviewEntriesByStatus(entries.value, reviewStatuses)
  }

  function invertVisibleSelection() {
    invertReviewEntrySelection(filteredEntries.value)
    lastClickedIndex.value = -1
  }

  function clearSelection() {
    deselectReviewEntries(entries.value)
    lastClickedIndex.value = -1
  }

  function onCheckboxClick(entry: any, event: MouseEvent) {
    lastClickedIndex.value = applyReviewSelectionClick(entries.value, entry, event.shiftKey, lastClickedIndex.value)
  }

  return {
    lastClickedIndex,
    selectVisible,
    selectNeedsReview,
    invertVisibleSelection,
    clearSelection,
    onCheckboxClick
  }
}
