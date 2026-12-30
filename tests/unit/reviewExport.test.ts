import { describe, expect, it } from 'vitest'
import {
  buildReviewExportBody,
  buildReviewPreviewQuery,
  resolveReviewExportStyle,
  resolveReviewTaskExportSettings
} from '../../shared/reviewExport'
import { createSubtitleStyle } from '../../shared/subtitleStyles'

describe('review export helpers', () => {
  it('builds the export request body without changing field order or names', () => {
    const subtitleStyle = createSubtitleStyle('mono_clean', 'translated')
    expect(buildReviewExportBody({
      outputMode: 'translated',
      subtitleStylePreset: 'mono_clean',
      subtitleStyle,
      subtitleFormat: 'srt',
      bilingualLayout: 'translated_first'
    })).toEqual({
      outputMode: 'translated',
      subtitleStylePreset: 'mono_clean',
      subtitleStyle,
      subtitleFormat: 'srt',
      bilingualLayout: 'translated_first'
    })
  })

  it('builds the preview query and serializes the style payload', () => {
    const subtitleStyle = createSubtitleStyle('bilingual_simple', 'bilingual')
    const query = buildReviewPreviewQuery({
      format: 'ass',
      bilingualLayout: 'original_first',
      outputMode: 'bilingual',
      subtitleStylePreset: 'bilingual_simple',
      subtitleStyle
    })

    expect(query).toEqual({
      format: 'ass',
      bilingualLayout: 'original_first',
      outputMode: 'bilingual',
      subtitleStylePreset: 'bilingual_simple',
      subtitleStyle: JSON.stringify(subtitleStyle)
    })
    expect(JSON.parse(query.subtitleStyle)).toEqual(subtitleStyle)
  })

  it('reuses the task style when the preset still matches', () => {
    const taskStyle = createSubtitleStyle('mono_clean', 'translated')
    expect(resolveReviewExportStyle(taskStyle, 'mono_clean', 'translated')).toBe(taskStyle)
  })

  it('rebuilds the style when the task style preset no longer matches', () => {
    const taskStyle = createSubtitleStyle('bilingual_simple', 'bilingual')
    expect(resolveReviewExportStyle(taskStyle, 'mono_clean', 'translated')).toEqual(
      createSubtitleStyle('mono_clean', 'translated')
    )
  })

  it('normalizes task export settings and defaults missing formats to srt', () => {
    expect(resolveReviewTaskExportSettings({
      outputMode: 'bilingual',
      subtitleStylePreset: 'bilingual_cinema',
      subtitleStyle: createSubtitleStyle('bilingual_cinema', 'bilingual'),
      subtitleFormat: 'ass'
    })).toMatchObject({
      outputMode: 'bilingual',
      subtitleStylePreset: 'bilingual_cinema',
      subtitleFormat: 'ass'
    })

    expect(resolveReviewTaskExportSettings({
      outputMode: 'translated',
      subtitleFormat: 'both'
    })).toMatchObject({
      outputMode: 'translated',
      subtitleStyle: undefined,
      subtitleStylePreset: 'mono_clean',
      subtitleFormat: 'both'
    })
  })

  it('falls back to translated output mode and the bilingual preset', () => {
    expect(resolveReviewTaskExportSettings({})).toMatchObject({
      outputMode: 'translated',
      subtitleStylePreset: 'mono_clean',
      subtitleFormat: 'srt'
    })
  })
})
