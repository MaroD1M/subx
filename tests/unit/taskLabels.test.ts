import { describe, expect, it } from 'vitest'
import {
  BILINGUAL_LAYOUT_LABELS,
  BILINGUAL_LAYOUT_OPTIONS,
  OUTPUT_MODE_LABELS,
  OUTPUT_MODE_OPTIONS,
  SOURCE_TYPE_LABELS,
  SUBTITLE_FORMAT_LABELS,
  SUBTITLE_FORMAT_OPTIONS,
  taskLabel
} from '~~/shared/taskLabels'

describe('shared task labels', () => {
  it('keeps option values and display labels aligned', () => {
    for (const item of OUTPUT_MODE_OPTIONS) expect(OUTPUT_MODE_LABELS[item.value]).toBeTruthy()
    for (const item of SUBTITLE_FORMAT_OPTIONS) expect(SUBTITLE_FORMAT_LABELS[item.value]).toBeTruthy()
    for (const item of BILINGUAL_LAYOUT_OPTIONS) expect(BILINGUAL_LAYOUT_LABELS[item.value]).toBeTruthy()
  })

  it('falls back to raw values and supplied defaults', () => {
    expect(taskLabel(SUBTITLE_FORMAT_LABELS, 'srt')).toBe('SRT')
    expect(taskLabel(SOURCE_TYPE_LABELS, 'asr')).toBe('ASR')
    expect(taskLabel(SUBTITLE_FORMAT_LABELS, 'custom', 'custom')).toBe('custom')
    expect(taskLabel(SUBTITLE_FORMAT_LABELS, '', 'SRT')).toBe('SRT')
  })
})
