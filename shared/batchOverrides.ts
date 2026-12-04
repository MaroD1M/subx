import type { BatchFileOverride } from '../types'
import { SOURCE_TYPE_LABELS } from './taskLabels'

export function mergeBatchFileOverride(
  current: BatchFileOverride | undefined,
  patch: Partial<BatchFileOverride>
): BatchFileOverride {
  const next: Record<string, unknown> = { ...(current || {}), ...patch }
  for (const field of Object.keys(next)) {
    if (next[field] === undefined) delete next[field]
  }
  return next as BatchFileOverride
}

export function batchOverrideSummary(override?: BatchFileOverride) {
  if (!override) return ''
  const parts: string[] = []
  if (override.sourceType) parts.push(SOURCE_TYPE_LABELS[override.sourceType] || override.sourceType)
  if (override.trackIndex != null) parts.push(`#${override.trackIndex}`)
  if (override.outputMode) parts.push(override.outputMode === 'bilingual' ? '双语' : override.outputMode === 'original' ? '原字幕' : '译文')
  if (override.subtitleFormat) parts.push(String(override.subtitleFormat).toUpperCase())
  if (override.targetLanguage) parts.push(override.targetLanguage)
  return parts.join(' · ') || '已覆盖'
}

export function trackSignature(track: any) {
  return `${track?.index}:${track?.codec || ''}:${track?.language || ''}:${track?.isForced ? 1 : 0}`
}
