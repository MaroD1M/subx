// @vitest-environment happy-dom
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ReviewPage from '../review/[id].vue'
import type { VueWrapper } from '@vue/test-utils'

const toastAdd = vi.fn()
const confirmMock = vi.fn(async () => true)
const appConfig = ref({ qualityScoreThreshold: 0.7, glossary: {} })
const fetchMock = vi.fn()
const retranslateBodies: Array<{ subtitleIds: string[] }> = []
const jobs = new Map<string, string[]>()
let jobSequence = 0

const entries = [
  { subtitleId: 1, selected: false, reviewStatus: 'translated', asrConfidence: 0.9, qualityScore: 0.9, originalText: 'Alpha one', translatedText: '译文 1', finalText: '最终 1', startTime: '00:00:01,000', endTime: '00:00:02,000', reviewReasons: [], qualityIssues: [] },
  { subtitleId: 2, selected: false, reviewStatus: 'translated', asrConfidence: 0.9, qualityScore: 0.9, originalText: 'Beta two', translatedText: '译文 2', finalText: '最终 2', startTime: '00:00:03,000', endTime: '00:00:04,000', reviewReasons: [], qualityIssues: [] },
  { subtitleId: 3, selected: false, reviewStatus: 'translated', asrConfidence: 0.9, qualityScore: 0.9, originalText: 'Alpha three', translatedText: '译文 3', finalText: '最终 3', startTime: '00:00:05,000', endTime: '00:00:06,000', reviewReasons: [], qualityIssues: [] },
  { subtitleId: 4, selected: false, reviewStatus: 'translated', asrConfidence: 0.9, qualityScore: 0.9, originalText: 'Beta four', translatedText: '译文 4', finalText: '最终 4', startTime: '00:00:07,000', endTime: '00:00:08,000', reviewReasons: [], qualityIssues: [] }
]

function reviewPayload() {
  return {
    summary: { total: entries.length, needsReview: 0, edited: 0 },
    task: { outputMode: 'translated', bilingualLayout: 'translated_first', subtitleStylePreset: 'bilingual_simple', subtitleFormat: 'srt' },
    entries: entries.map(entry => ({ ...entry, selected: false }))
  }
}

async function defaultFetchMock(url: string, options: any = {}) {
  const target = String(url)
  if (target.endsWith('/review') && !options.method) return reviewPayload()
  if (target.endsWith('/review-preview')) return { content: '' }
  if (target.endsWith('/proofread')) return { available: false }
  if (target.includes('/review-jobs/latest')) return { job: null, jobs: [] }
  if (target.endsWith('/review-retranslate')) {
    retranslateBodies.push(options.body)
    const id = `job-${++jobSequence}`
    jobs.set(id, options.body.subtitleIds.map(String))
    return { success: true, job: { id, total: options.body.subtitleIds.length, completed: 0, status: 'queued', kind: 'retranslate' } }
  }
  if (target.includes('/api/review-jobs/')) {
    const id = target.split('/').pop() || ''
    const ids = jobs.get(id) || []
    return {
      job: {
        id,
        status: 'done',
        total: ids.length,
        completed: ids.length,
        result: {
          updated: ids.length,
          entries: ids.map(subtitleId => ({ subtitleId, failed: false })),
          failed: [],
          missing: []
        }
      }
    }
  }
  return {}
}

beforeAll(() => {
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('reactive', reactive)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('nextTick', nextTick)
  vi.stubGlobal('onMounted', onMounted)
  vi.stubGlobal('onBeforeUnmount', onBeforeUnmount)
  vi.stubGlobal('onBeforeRouteLeave', () => {})
  vi.stubGlobal('definePageMeta', () => {})
  vi.stubGlobal('useHead', () => {})
  vi.stubGlobal('useRoute', () => ({ params: { id: 'task-retranslate' }, query: {} }))
  vi.stubGlobal('useToast', () => ({ add: toastAdd }))
  vi.stubGlobal('useConfirm', () => ({ confirm: confirmMock }))
  vi.stubGlobal('useAppConfigData', () => ({ data: appConfig, refresh: vi.fn(async () => {}) }))
  vi.stubGlobal('useTimeZone', () => 'Asia/Shanghai')
  vi.stubGlobal('navigateTo', vi.fn())
  vi.stubGlobal('$fetch', fetchMock)
})

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(defaultFetchMock)
  toastAdd.mockClear()
  confirmMock.mockClear()
  retranslateBodies.length = 0
  jobs.clear()
  jobSequence = 0
})

const passthrough = (tag = 'div') => ({ template: `<${tag}><slot /></${tag}>` })

const stubs = {
  AppContainer: passthrough(),
  AppPagination: {
    name: 'AppPagination',
    props: ['page', 'pageSize', 'totalPages', 'total'],
    emits: ['update:page', 'update:pageSize'],
    template: '<div><slot name="summary" /></div>'
  },
  AppEmptyState: { template: '<div><slot name="actions" /></div>' },
  AppStickyBar: { template: '<div><slot name="info" /><slot name="actions" /></div>' },
  PageHeader: { template: '<header><slot name="actions" /><slot /></header>' },
  ReviewEntryCard: {
    props: ['entry'],
    emits: ['toggle-select', 'retranslate', 'update-final', 'update-time', 'move-up', 'move-down', 'play', 'shift-translation', 'shift-final', 'restore-translated', 'use-original'],
    template: `
      <div :id="'review-entry-' + entry.subtitleId">
        <button :class="'select-' + entry.subtitleId" @click="$emit('toggle-select', entry, { shiftKey: false })">select</button>
        <button :class="'single-' + entry.subtitleId" @click="$emit('retranslate', entry)">single</button>
        <button :class="'edit-' + entry.subtitleId" @click="$emit('update-final', entry, (entry.finalText || '') + '!')">edit</button>
        <span class="final">{{ entry.finalText }}</span>
      </div>
    `
  },
  ReviewGuideModal: true,
  ReviewProofreadPanel: true,
  ReviewWaveform: true,
  SubtitleStyleEditor: true,
  UIcon: true,
  UBadge: { template: '<span><slot /></span>' },
  UCheckbox: { props: ['modelValue'], template: '<input type="checkbox" />' },
  UFormField: { props: ['label'], template: '<label>{{ label }}<slot /></label>' },
  UInput: {
    props: ['modelValue', 'type', 'placeholder', 'ariaLabel'],
    emits: ['update:modelValue'],
    template: '<input :value="modelValue" :type="type" :placeholder="placeholder" :aria-label="ariaLabel" @input="$emit(\'update:modelValue\', $event.target.value)" />'
  },
  UModal: true,
  UPopover: { template: '<div><slot /><div class="popover-content"><slot name="content" /></div></div>' },
  USelect: {
    props: ['modelValue', 'items'],
    emits: ['update:modelValue'],
    template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in (items || [])" :key="item.value" :value="item.value">{{ item.label }}</option></select>'
  },
  USlideover: true,
  UTextarea: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />'
  },
  UButton: {
    props: ['label', 'disabled', 'loading', 'icon'],
    emits: ['click'],
    template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>'
  }
}

async function mountPage(): Promise<VueWrapper<any>> {
  const wrapper = mount({
    components: { ReviewPage },
    template: '<Suspense><ReviewPage /></Suspense>'
  }, { global: { stubs } })
  await flushPromises()
  return wrapper
}

function findButton(wrapper: VueWrapper<any>, label: string) {
  return wrapper.findAll('button').find(button => button.text().trim() === label)
}

async function clickButton(wrapper: VueWrapper<any>, label: string) {
  const button = findButton(wrapper, label)
  expect(button, `button ${label}`).toBeTruthy()
  await button!.trigger('click')
  await flushPromises()
}

async function selectEntry(wrapper: VueWrapper<any>, subtitleId: number) {
  await wrapper.find(`.select-${subtitleId}`).trigger('click')
  await nextTick()
}

async function waitForBody(count: number) {
  await vi.waitFor(() => {
    expect(retranslateBodies).toHaveLength(count)
  })
  return retranslateBodies[count - 1]!
}

describe('review retranslate requests', () => {
  it('submits every selected subtitle id, including entries outside the current filter', async () => {
    const wrapper = await mountPage()
    await selectEntry(wrapper, 2)
    await selectEntry(wrapper, 4)
    await clickButton(wrapper, '重译选中')

    const body = await waitForBody(1)
    expect(body.subtitleIds).toEqual(['2', '4'])
    wrapper.unmount()
  })

  it('submits only the clicked subtitle id for a single retranslation', async () => {
    const wrapper = await mountPage()
    await selectEntry(wrapper, 2)
    await selectEntry(wrapper, 4)
    await wrapper.find('.single-3').trigger('click')
    await flushPromises()

    const body = await waitForBody(1)
    expect(body.subtitleIds).toEqual(['3'])
    wrapper.unmount()
  })

  it('refreshes both the requested id and extra ids from a merged job', async () => {
    let retranslated = false
    fetchMock.mockImplementation(async (url: string, options: any = {}) => {
      if (String(url).endsWith('/review-retranslate')) retranslated = true
      if (String(url).endsWith('/review') && !options.method && retranslated) {
        return {
          ...reviewPayload(),
          entries: entries.map(entry => ({
            ...entry,
            translatedText: entry.subtitleId === 2 ? 'server-2' : entry.subtitleId === 4 ? 'server-4' : entry.translatedText,
            finalText: entry.subtitleId === 2 ? 'server-2' : entry.subtitleId === 4 ? 'server-4' : entry.finalText
          }))
        }
      }
      if (String(url).includes('/api/review-jobs/')) {
        return {
          job: {
            status: 'done',
            total: 2,
            completed: 2,
            result: {
              updated: 2,
              entries: [{ subtitleId: '2', failed: false }, { subtitleId: '4', failed: false }],
              failed: [],
              missing: []
            }
          }
        }
      }
      return defaultFetchMock(url, options)
    })
    const wrapper = await mountPage()
    await selectEntry(wrapper, 2)
    await clickButton(wrapper, '重译选中')
    await waitForBody(1)

    await vi.waitFor(() => {
      expect(wrapper.find('#review-entry-2').text()).toContain('server-2')
    })
    expect(wrapper.find('#review-entry-4').text()).toContain('server-4')
    expect(wrapper.find('#review-entry-1').text()).toContain('最终 1')
    wrapper.unmount()
  })

  it('submits the full filtered id set across pages', async () => {
    const wrapper = await mountPage()
    const pagination = wrapper.findComponent({ name: 'AppPagination' })
    pagination.vm.$emit('update:page-size', 1)
    pagination.vm.$emit('update:page', 2)
    await wrapper.find('input[aria-label="搜索字幕内容"]').setValue('Alpha')
    await new Promise(resolve => setTimeout(resolve, 220))
    await flushPromises()
    await clickButton(wrapper, '重译筛选')

    const body = await waitForBody(1)
    expect(body.subtitleIds).toEqual(['1', '3'])
    wrapper.unmount()
  })
})

describe('review selection toolbar', () => {
  it('hides batch operations until an entry is selected', async () => {
    const wrapper = await mountPage()
    expect(wrapper.text()).not.toContain('所选上移')
    expect(wrapper.text()).not.toContain('时间轴')

    await selectEntry(wrapper, 1)

    expect(wrapper.text()).toContain('所选上移')
    expect(wrapper.text()).toContain('所选下移')
    expect(wrapper.text()).toContain('时间轴')
    expect(wrapper.text()).toContain('文本')
    wrapper.unmount()
  })

  it('moves the selected entries to the top in one action', async () => {
    const wrapper = await mountPage()
    await selectEntry(wrapper, 3)
    await clickButton(wrapper, '置顶所选')

    const ids = wrapper.findAll('[id^="review-entry-"]').map(node => node.attributes('id'))
    expect(ids).toEqual(['review-entry-3', 'review-entry-1', 'review-entry-2', 'review-entry-4'])
    wrapper.unmount()
  })
})
