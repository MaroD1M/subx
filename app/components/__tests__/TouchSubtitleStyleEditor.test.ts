// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import TouchSubtitleStyleEditor from '../touch/TouchSubtitleStyleEditor.vue'
import { createSubtitleStyle } from '../../../shared/subtitleStyles'

const stubs = {
  TouchSegmented: true,
  TouchStepper: true,
  TouchToggle: true,
  TouchColorField: true
}

function mountEditor(overrides: Record<string, any> = {}) {
  vi.stubGlobal('$fetch', vi.fn(async () => ({ fonts: [], available: false })))
  return mount(TouchSubtitleStyleEditor, {
    props: {
      modelValue: createSubtitleStyle('bilingual_simple', 'bilingual'),
      outputMode: 'bilingual',
      subtitleFormat: 'ass',
      bilingualLayout: 'translated_first',
      ...overrides
    },
    global: { stubs }
  })
}

function previewLineOrder(wrapper: ReturnType<typeof mountEditor>) {
  const spans = wrapper.findAll('span')
  return {
    original: spans.findIndex(span => span.text() === 'This is the original subtitle.'),
    translated: spans.findIndex(span => span.text() === '这是译文示例字幕。')
  }
}

describe('TouchSubtitleStyleEditor', () => {
  it('shows translated preview above original for translated_first', () => {
    const order = previewLineOrder(mountEditor({ bilingualLayout: 'translated_first' }))
    expect(order.translated).toBeGreaterThanOrEqual(0)
    expect(order.original).toBeGreaterThanOrEqual(0)
    expect(order.translated).toBeLessThan(order.original)
  })

  it('shows original preview above translated for original_first', () => {
    const order = previewLineOrder(mountEditor({ bilingualLayout: 'original_first' }))
    expect(order.original).toBeGreaterThanOrEqual(0)
    expect(order.translated).toBeGreaterThanOrEqual(0)
    expect(order.original).toBeLessThan(order.translated)
  })

  it('shows only the selected language for mono output modes', () => {
    const translated = previewLineOrder(mountEditor({ outputMode: 'translated' }))
    expect(translated.translated).toBeGreaterThanOrEqual(0)
    expect(translated.original).toBe(-1)

    const original = previewLineOrder(mountEditor({ outputMode: 'original' }))
    expect(original.original).toBeGreaterThanOrEqual(0)
    expect(original.translated).toBe(-1)
  })
})
