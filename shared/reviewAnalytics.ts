import {
  isReviewFinalDiffersFromTranslation,
  isReviewFinalSameAsSource,
  isReviewLatinHeavy,
  isReviewNeedsAttention,
  isReviewOverlong,
  isReviewSameAsSource,
  isReviewTranslationEmpty
} from './reviewFilters'

export interface ReviewAnalyticsEntry {
  subtitleId?: string | number
  originalText?: string
  translatedText?: string
  finalText?: string
  reviewStatus?: string
  reviewReasons?: string[]
  asrConfidence?: number | null
  qualityScore?: number | null
  edited?: boolean
  selected?: boolean
}

export interface ReviewEntryAnalysis {
  empty: boolean
  same: boolean
  finalSame: boolean
  finalDiffers: boolean
  latinHeavy: boolean
  overlong: boolean
  needsAttention: boolean
  dirty: boolean
  selected: boolean
  reasons: Set<string>
}

interface ReviewEntryContentAnalysis {
  originalText: unknown
  translatedText: unknown
  finalText: unknown
  reviewStatus: unknown
  qualityScore: unknown
  asrConfidence: unknown
  reasonsKey: string
  qualityThreshold: number
  empty: boolean
  same: boolean
  finalSame: boolean
  finalDiffers: boolean
  latinHeavy: boolean
  overlong: boolean
  needsAttention: boolean
  reasons: Set<string>
}

export interface ReviewAnalyticsStats {
  all: number
  needs_review: number
  translated: number
  accepted_same: number
  fallback_original: number
  missing: number
  edited: number
  empty: number
  same: number
  untranslated: number
  finalSame: number
  finalDiffers: number
  latinHeavy: number
  overlong: number
  needsAttention: number
}

export interface ReviewAnalytics<T extends ReviewAnalyticsEntry = ReviewAnalyticsEntry> {
  stats: ReviewAnalyticsStats
  byId: Map<string, ReviewEntryAnalysis>
  reasonCounts: Map<string, number>
  dirtyEntries: T[]
  selectedEntries: T[]
}

const needsReviewStatuses = ['needs_review', 'fallback_original', 'missing']

const reviewContentAnalysisCache = new WeakMap<object, ReviewEntryContentAnalysis>()

function reviewReasonsKey(entry: ReviewAnalyticsEntry) {
  const reasons = Array.isArray(entry?.reviewReasons) ? entry.reviewReasons : []
  return reasons.map(String).join('\u0000')
}

function analyzeReviewEntry(entry: ReviewAnalyticsEntry, quality: number): ReviewEntryContentAnalysis {
  const reasonsKey = reviewReasonsKey(entry)
  const cached = reviewContentAnalysisCache.get(entry)
  if (
    cached
    && cached.originalText === entry.originalText
    && cached.translatedText === entry.translatedText
    && cached.finalText === entry.finalText
    && cached.reviewStatus === entry.reviewStatus
    && cached.qualityScore === entry.qualityScore
    && cached.asrConfidence === entry.asrConfidence
    && cached.reasonsKey === reasonsKey
    && cached.qualityThreshold === quality
  ) {
    return cached
  }

  const reasons = new Set<string>((Array.isArray(entry?.reviewReasons) ? entry.reviewReasons : []).map((reason: any) => String(reason)))
  const next: ReviewEntryContentAnalysis = {
    originalText: entry.originalText,
    translatedText: entry.translatedText,
    finalText: entry.finalText,
    reviewStatus: entry.reviewStatus,
    qualityScore: entry.qualityScore,
    asrConfidence: entry.asrConfidence,
    reasonsKey,
    qualityThreshold: quality,
    empty: isReviewTranslationEmpty(entry),
    same: isReviewSameAsSource(entry),
    finalSame: isReviewFinalSameAsSource(entry),
    finalDiffers: isReviewFinalDiffersFromTranslation(entry),
    latinHeavy: isReviewLatinHeavy(entry),
    overlong: isReviewOverlong(entry),
    needsAttention: isReviewNeedsAttention(entry, quality),
    reasons
  }
  reviewContentAnalysisCache.set(entry, next)
  return next
}

export function buildReviewAnalytics<T extends ReviewAnalyticsEntry>(
  entries: T[],
  qualityThreshold: number,
  isDirty: (entry: T) => boolean
): ReviewAnalytics<T> {
  const stats: ReviewAnalyticsStats = {
    all: 0,
    needs_review: 0,
    translated: 0,
    accepted_same: 0,
    fallback_original: 0,
    missing: 0,
    edited: 0,
    empty: 0,
    same: 0,
    untranslated: 0,
    finalSame: 0,
    finalDiffers: 0,
    latinHeavy: 0,
    overlong: 0,
    needsAttention: 0
  }
  const byId = new Map<string, ReviewEntryAnalysis>()
  const reasonCounts = new Map<string, number>()
  const dirtyEntries: T[] = []
  const selectedEntries: T[] = []

  for (const entry of entries) {
    stats.all += 1
    const status = String(entry.reviewStatus || '')
    if (needsReviewStatuses.includes(status)) stats.needs_review += 1
    if (status === 'translated') stats.translated += 1
    if (status === 'accepted_same') stats.accepted_same += 1
    if (status === 'fallback_original') stats.fallback_original += 1
    if (status === 'missing') stats.missing += 1
    if (entry.edited) stats.edited += 1

    const content = analyzeReviewEntry(entry, qualityThreshold)
    const dirty = isDirty(entry)
    const selected = !!entry.selected

    if (content.empty) stats.empty += 1
    if (content.same) stats.same += 1
    if (content.empty || content.same) stats.untranslated += 1
    if (content.finalSame) stats.finalSame += 1
    if (content.finalDiffers) stats.finalDiffers += 1
    if (content.latinHeavy) stats.latinHeavy += 1
    if (content.overlong) stats.overlong += 1
    if (content.needsAttention) stats.needsAttention += 1
    for (const reason of content.reasons) reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1)
    if (dirty) dirtyEntries.push(entry)
    if (selected) selectedEntries.push(entry)

    byId.set(String(entry.subtitleId), {
      empty: content.empty,
      same: content.same,
      finalSame: content.finalSame,
      finalDiffers: content.finalDiffers,
      latinHeavy: content.latinHeavy,
      overlong: content.overlong,
      needsAttention: content.needsAttention,
      dirty,
      selected,
      reasons: content.reasons
    })
  }

  return { stats, byId, reasonCounts, dirtyEntries, selectedEntries }
}
