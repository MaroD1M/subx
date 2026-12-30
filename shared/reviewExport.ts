import type { SubtitleOutputStyle } from '../types'
import { createSubtitleStyle, normalizeSubtitleStylePreset } from './subtitleStyles'

export type ReviewExportMode = 'translated' | 'bilingual' | 'original'
export type ReviewExportFormat = 'srt' | 'ass' | 'vtt' | 'ttml' | 'both'
export type ReviewBilingualLayout = 'translated_first' | 'original_first'

export interface ReviewExportSettings {
  outputMode: ReviewExportMode | string
  subtitleStylePreset: string
  subtitleStyle: SubtitleOutputStyle
  subtitleFormat: ReviewExportFormat | string
  bilingualLayout: ReviewBilingualLayout | string
}

export interface ReviewPreviewSettings {
  format: ReviewExportFormat | string
  bilingualLayout: ReviewBilingualLayout | string
  outputMode: ReviewExportMode | string
  subtitleStylePreset: string
  subtitleStyle: SubtitleOutputStyle
}

export interface ReviewTaskExportSettings {
  outputMode: ReviewExportMode
  subtitleStyle: SubtitleOutputStyle | undefined
  subtitleStylePreset: string
  subtitleFormat: ReviewExportFormat
}

export function buildReviewExportBody(settings: ReviewExportSettings) {
  return {
    outputMode: settings.outputMode,
    subtitleStylePreset: settings.subtitleStylePreset,
    subtitleStyle: settings.subtitleStyle,
    subtitleFormat: settings.subtitleFormat,
    bilingualLayout: settings.bilingualLayout
  }
}

export function buildReviewPreviewQuery(settings: ReviewPreviewSettings) {
  return {
    format: settings.format,
    bilingualLayout: settings.bilingualLayout,
    outputMode: settings.outputMode,
    subtitleStylePreset: settings.subtitleStylePreset,
    subtitleStyle: JSON.stringify(settings.subtitleStyle)
  }
}

export function resolveReviewExportStyle(
  taskStyle: SubtitleOutputStyle | undefined,
  presetId: string,
  outputMode: string
): SubtitleOutputStyle {
  if (taskStyle && taskStyle.presetId === presetId) return taskStyle
  return createSubtitleStyle(presetId, outputMode)
}

export function resolveReviewTaskExportSettings(task: any): ReviewTaskExportSettings {
  const outputMode = (task?.outputMode || 'translated') as ReviewExportMode
  const subtitleFormat: ReviewExportFormat = ['srt', 'ass', 'vtt', 'ttml', 'both'].includes(String(task?.subtitleFormat))
    ? task.subtitleFormat
    : 'srt'
  return {
    outputMode,
    subtitleStyle: task?.subtitleStyle || undefined,
    subtitleStylePreset: normalizeSubtitleStylePreset(
      task?.subtitleStylePreset || task?.subtitleStyle?.presetId || 'bilingual_simple',
      outputMode
    ),
    subtitleFormat
  }
}
