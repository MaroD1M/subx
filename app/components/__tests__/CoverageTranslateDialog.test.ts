// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CoverageTranslateDialog from '../CoverageTranslateDialog.vue'
import { createSubtitleStyle } from '../../../shared/subtitleStyles'
import type { CoverageTranslateFile, CoverageTranslatePayload } from '../../../shared/coverageTranslate'

const files: CoverageTranslateFile[] = [
  { path: 'Show/S01E01.mkv', name: 'S01E01.mkv', rootId: 'tv', seriesKey: 'show', seriesTitle: 'Show' },
  { path: 'Show/S01E02.mkv', name: 'S01E02.mkv', rootId: 'tv', seriesKey: 'show', seriesTitle: 'Show' },
  { path: 'Movies/Film.mkv', name: 'Film.mkv', rootId: 'tv' }
]

const config = {
  defaultModel: 'gpt-test',
  targetLanguage: 'zh-CN',
  outputMode: 'translated',
  subtitleFormat: 'srt',
  bilingualLayout: 'translated_first',
  stylePreset: 'default',
  subtitleStyle: createSubtitleStyle('mono_clean', 'translated'),
  customStylePresets: [],
  asrEnabled: true
}

const stubs = {
  UIcon: true,
  UModal: {
    props: ['open', 'title', 'description'],
    template: '<div v-if="open"><slot name="body" /><slot name="footer" /></div>'
  },
  USlideover: {
    props: ['open', 'title', 'description'],
    template: '<div v-if="open"><slot name="body" /><slot name="footer" /></div>'
  },
  UFormField: { props: ['label'], template: '<label>{{ label }}<slot /></label>' },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />'
  },
  USelect: {
    props: ['modelValue', 'items', 'disabled'],
    emits: ['update:modelValue'],
    template: '<select :value="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in items" :key="item.value" :value="item.value">{{ item.label }}</option></select>'
  },
  USwitch: {
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: '<button type="button" role="switch" :aria-checked="String(modelValue)" :disabled="disabled" @click="$emit(\'update:modelValue\', !modelValue)" />'
  },
  URadioGroup: {
    props: ['modelValue', 'items'],
    emits: ['update:modelValue'],
    template: '<div><button v-for="item in items" :key="item.value" type="button" :data-mode="item.value" @click="$emit(\'update:modelValue\', item.value)">{{ item.label }}</button></div>'
  },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    emits: ['click'],
    template: '<button type="button" :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>'
  },
  SubtitleStyleEditor: true
}

const fetchMock = vi.fn(async (url: string, options: any = {}) => {
  if (url === '/api/tracks') {
    const path = String(options.query?.path || '')
    if (path.includes('S01E01')) {
      return {
        tracks: [
          { index: 0, codec: 'subrip', language: 'en', isSupported: true, isDefault: true },
          { index: 2, codec: 'subrip', language: 'zh', title: '简体中文', isSupported: true }
        ],
        audioTracks: []
      }
    }
    if (path.includes('S01E02')) {
      return {
        tracks: [],
        audioTracks: [
          { index: 1, codec: 'aac', language: 'en', isDefault: true, channels: 2 }
        ]
      }
    }
  }
  return {}
})

function mountDialog(configOverride: Record<string, any> = {}) {
  return mount(CoverageTranslateDialog, {
    props: {
      open: true,
      files,
      config: { ...config, ...configOverride },
      targetLanguage: 'zh-CN'
    },
    global: { stubs }
  })
}

function findButton(wrapper: ReturnType<typeof mountDialog>, text: string) {
  const button = wrapper.findAll('button').find(item => item.text().includes(text))
  if (!button) throw new Error(`Button not found: ${text}`)
  return button
}

async function submit(wrapper: ReturnType<typeof mountDialog>) {
  await findButton(wrapper, '创建 3 个翻译任务').trigger('click')
  await flushPromises()
  return wrapper.emitted('submit')?.at(-1)?.[0] as CoverageTranslatePayload
}

beforeEach(() => {
  fetchMock.mockClear()
  vi.stubGlobal('$fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CoverageTranslateDialog', () => {
  it('submits batch defaults without probing tracks', async () => {
    const wrapper = mountDialog()
    const payload = await submit(wrapper)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(payload.defaults).toMatchObject({
      model: 'gpt-test',
      targetLanguage: 'zh-CN',
      outputMode: 'translated',
      subtitleFormat: 'srt',
      stylePreset: 'default',
      trackPolicy: {
        preferDefault: true,
        allowForcedSubtitle: false,
        fallbackToAsr: true
      }
    })
    expect(payload.files).toEqual([
      { path: 'Show/S01E01.mkv', rootId: 'tv' },
      { path: 'Show/S01E02.mkv', rootId: 'tv' },
      { path: 'Movies/Film.mkv', rootId: 'tv' }
    ])
  })

  it('loads tracks lazily and submits an embedded subtitle override', async () => {
    const wrapper = mountDialog()
    await findButton(wrapper, 'S01E01.mkv').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/tracks', {
      query: { path: 'Show/S01E01.mkv', rootId: 'tv' }
    })
    await findButton(wrapper, '指定字幕轨').trigger('click')
    await findButton(wrapper, '#2').trigger('click')

    const payload = await submit(wrapper)
    expect(payload.files[0]).toEqual({
      path: 'Show/S01E01.mkv',
      rootId: 'tv',
      sourceType: 'embedded',
      trackIndex: 2
    })
    expect(payload.files[1]).toEqual({ path: 'Show/S01E02.mkv', rootId: 'tv' })
  })

  it('submits an ASR audio override for one file', async () => {
    const wrapper = mountDialog()
    await findButton(wrapper, 'S01E02.mkv').trigger('click')
    await flushPromises()

    await findButton(wrapper, '使用语音识别').trigger('click')
    await findButton(wrapper, '#1').trigger('click')

    const payload = await submit(wrapper)
    expect(payload.files[1]).toEqual({
      path: 'Show/S01E02.mkv',
      rootId: 'tv',
      sourceType: 'asr',
      trackIndex: 1
    })
    expect(payload.files[0]).toEqual({ path: 'Show/S01E01.mkv', rootId: 'tv' })
  })

  it('auto-selects the first available track after loading', async () => {
    const wrapper = mountDialog()
    await findButton(wrapper, 'S01E01.mkv').trigger('click')
    await flushPromises()

    await findButton(wrapper, '指定字幕轨').trigger('click')
    const payload = await submit(wrapper)
    expect(payload.files[0]).toMatchObject({
      path: 'Show/S01E01.mkv',
      rootId: 'tv',
      sourceType: 'embedded',
      trackIndex: 0
    })
  })

  it('blocks submit when a non-default override has no selected track', async () => {
    const wrapper = mountDialog()
    await findButton(wrapper, 'Film.mkv').trigger('click')
    await flushPromises()

    await findButton(wrapper, '指定字幕轨').trigger('click')
    await findButton(wrapper, '创建 3 个翻译任务').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(wrapper.text()).toContain('尚未选择有效轨道')
  })

  it('only applies a track override to group members with the same track', async () => {
    const wrapper = mountDialog()
    await findButton(wrapper, 'S01E01.mkv').trigger('click')
    await flushPromises()
    await findButton(wrapper, '指定字幕轨').trigger('click')
    await findButton(wrapper, '#2').trigger('click')
    await findButton(wrapper, '应用到同组').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('已跳过')

    const payload = await submit(wrapper)
    expect(payload.files[0]).toMatchObject({
      path: 'Show/S01E01.mkv',
      rootId: 'tv',
      sourceType: 'embedded',
      trackIndex: 2
    })
    expect(payload.files[1]).toEqual({ path: 'Show/S01E02.mkv', rootId: 'tv' })
  })

  it('disables ASR overrides when speech recognition is not enabled', async () => {
    const wrapper = mountDialog({ asrEnabled: false })
    await findButton(wrapper, 'S01E02.mkv').trigger('click')
    await flushPromises()

    await findButton(wrapper, '使用语音识别').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('未启用语音识别')
    const payload = await submit(wrapper)
    expect(payload.files[1]).toEqual({ path: 'Show/S01E02.mkv', rootId: 'tv' })
  })
})
