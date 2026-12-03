// @vitest-environment happy-dom
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import CoveragePage from '../coverage.vue'

const toastAdd = vi.fn()
const confirm = vi.fn(async () => true)
const fetchMock = vi.fn()

let coverageData: Record<string, any>

function createCoverage() {
  return {
    rootId: 'root1',
    rootName: 'Library',
    targetLanguage: 'zh-CN',
    includeEmbedded: true,
    scanned: 4,
    truncated: false,
    cachedAt: new Date().toISOString(),
    hasCache: true,
    warnings: [],
    summary: { total: 4, done: 1, audio: 0, review: 0, processing: 0, failed: 1, missing: 1, ignored: 1 },
    series: [{ seriesKey: 'show', seriesTitle: 'Show', files: [] }],
    files: [
      { path: 'Show/S01E01.mkv', name: 'S01E01.mkv', rootId: 'root1', seriesKey: 'show', seriesTitle: 'Show', status: 'missing', targetLanguage: 'zh-CN' },
      { path: 'Show/S01E02.mkv', name: 'S01E02.mkv', rootId: 'root1', seriesKey: 'show', seriesTitle: 'Show', status: 'failed', targetLanguage: 'zh-CN', taskId: 'task-2', taskStatus: 'failed' },
      { path: 'Show/S01E03.mkv', name: 'S01E03.mkv', rootId: 'root1', seriesKey: 'show', seriesTitle: 'Show', status: 'done', targetLanguage: 'zh-CN', subtitlePath: 'Show/S01E03.zh.srt', subtitleSource: 'sidecar' },
      { path: 'Show/S01E04.mkv', name: 'S01E04.mkv', rootId: 'root1', seriesKey: 'show', seriesTitle: 'Show', status: 'ignored', targetLanguage: 'zh-CN', ignored: true }
    ]
  }
}

beforeAll(() => {
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('onMounted', onMounted)
  vi.stubGlobal('onBeforeUnmount', onBeforeUnmount)
  vi.stubGlobal('useHead', () => {})
  vi.stubGlobal('useToast', () => ({ add: toastAdd }))
  vi.stubGlobal('useConfirm', () => ({ confirm }))
  vi.stubGlobal('useTimeZone', () => 'Asia/Shanghai')
  vi.stubGlobal('useAppConfigData', () => ({
    data: ref({
      mediaRoots: [{ id: 'root1', name: 'Library', path: '/library', enabled: true }],
      targetLanguage: 'zh-CN'
    })
  }))
  vi.stubGlobal('$fetch', fetchMock)
})

beforeEach(() => {
  coverageData = createCoverage()
  fetchMock.mockReset()
  toastAdd.mockReset()
  confirm.mockReset()
  confirm.mockResolvedValue(true)
  fetchMock.mockImplementation(async (url: string, options: any = {}) => {
    if (url === '/api/library/coverage') return coverageData
    if (url === '/api/library/coverage/ignores' && options.method === 'POST') return { count: 1 }
    if (url === '/api/library/coverage/ignores') return { items: [] }
    if (url === '/api/library/coverage/ignores/unignore') return { removed: 1 }
    return {}
  })
})

const passthrough = (tag = 'div') => ({ template: `<${tag}><slot /></${tag}>` })

const stubs = {
  AppContainer: passthrough(),
  PageHeader: { props: ['title'], template: '<div><h1>{{ title }}</h1><slot name="actions" /></div>' },
  AppEmptyState: { props: ['title', 'description'], template: '<div class="empty-state">{{ title }}<slot name="actions" /></div>' },
  AppStatTile: { props: ['label', 'value'], template: '<div class="stat-tile">{{ label }} {{ value }}</div>' },
  AppPagination: true,
  AppSideDock: {
    props: ['icon', 'label', 'accessibleLabel', 'expanded', 'badge', 'badgeTone'],
    emits: ['click'],
    template: `<button type="button" :aria-label="accessibleLabel" @click="$emit('click')">{{ label }} {{ badge }}<slot name="tooltip" /></button>`
  },
  CoverageAutoFillPanel: true,
  CoverageTranslateDialog: {
    props: ['open', 'files'],
    template: '<div v-if="open" class="translate-dialog">{{ (files || []).map(file => file.path).join(",") }}</div>'
  },
  UIcon: true,
  USlideover: { props: ['open'], template: '<div v-if="open"><slot name="body" /></div>' },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    emits: ['click'],
    template: '<button type="button" :disabled="disabled" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>'
  },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />'
  },
  USelect: {
    props: ['modelValue', 'items'],
    emits: ['update:modelValue'],
    template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in (items || [])" :key="item.value" :value="item.value">{{ item.label }}</option></select>'
  },
  USwitch: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<button type="button" role="switch" :aria-checked="String(modelValue)" @click="$emit(\'update:modelValue\', !modelValue)" />'
  },
  UCheckbox: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input type="checkbox" :checked="modelValue" :aria-label="$attrs[\'aria-label\']" @change="$emit(\'update:modelValue\', !modelValue)" />'
  }
}

async function mountPage() {
  const wrapper = mount({
    components: { CoveragePage },
    template: '<Suspense><CoveragePage /></Suspense>'
  }, { global: { stubs } })
  await flushPromises()
  await flushPromises()
  return wrapper
}

function findButton(wrapper: Awaited<ReturnType<typeof mountPage>>, text: string) {
  const button = wrapper.findAll('button').find(item => item.text().trim().includes(text))
  if (!button) throw new Error(`Button not found: ${text}`)
  return button
}

describe('coverage page overview', () => {
  it('shows coverage summary in a floating drawer', async () => {
    const wrapper = await mountPage()

    const dock = wrapper.find('button[aria-label="打开覆盖概览"]')
    expect(dock.exists()).toBe(true)
    expect(dock.text()).toContain('33%')
    expect(wrapper.findAll('.stat-tile')).toHaveLength(0)

    await dock.trigger('click')
    await flushPromises()

    expect(wrapper.findAll('.stat-tile')).toHaveLength(6)
    expect(wrapper.text()).toContain('中文字幕 1')
    expect(wrapper.text()).toContain('缺失 1')
    expect(wrapper.text()).toContain('失败 1')
    expect(wrapper.text()).toContain('待核对 0')
    expect(wrapper.text()).toContain('中文音轨 0')
    expect(wrapper.text()).toContain('已忽略 1')
  })

  it('filters failed files from the overview drawer', async () => {
    const wrapper = await mountPage()

    await wrapper.find('button[aria-label="打开覆盖概览"]').trigger('click')
    await flushPromises()
    await wrapper.find('button[aria-label="筛选失败文件 1"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('S01E02.mkv')
    expect(wrapper.text()).not.toContain('S01E01.mkv')
    expect(wrapper.text()).not.toContain('S01E03.mkv')

    const failedCheckbox = wrapper.find('input[type="checkbox"]')
    expect(failedCheckbox.exists()).toBe(true)
    expect(String(failedCheckbox.attributes('aria-label'))).toContain('失败文件 S01E02.mkv')
    await failedCheckbox.trigger('change')
    expect(findButton(wrapper, '重试选中失败')).toBeTruthy()
  })
})

describe('coverage page processable selection', () => {
  it('treats missing and failed files as selectable and labels the translate action', async () => {
    const wrapper = await mountPage()

    const checkboxes = wrapper.findAll('input[type="checkbox"]')
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes.some(box => String(box.attributes('aria-label')).includes('缺失文件 S01E01.mkv'))).toBe(true)
    expect(checkboxes.some(box => String(box.attributes('aria-label')).includes('失败文件 S01E02.mkv'))).toBe(true)
    expect(wrapper.text()).toContain('已选 0 / 2')
    expect(wrapper.text()).toContain('个可处理文件')

    const failedBox = checkboxes.find(box => String(box.attributes('aria-label')).includes('失败文件'))!
    await failedBox.trigger('change')
    expect(wrapper.text()).toContain('已选 1 / 2')
    expect(findButton(wrapper, '重试选中失败')).toBeTruthy()
    expect(wrapper.findAll('button').some(button => button.text().includes('忽略选中缺失'))).toBe(false)

    const missingBox = wrapper.findAll('input[type="checkbox"]').find(box => String(box.attributes('aria-label')).includes('缺失文件'))!
    await missingBox.trigger('change')
    expect(wrapper.text()).toContain('已选 2 / 2')
    expect(findButton(wrapper, '翻译选中（缺失+失败）')).toBeTruthy()
    expect(wrapper.findAll('button').some(button => button.text().includes('忽略选中缺失'))).toBe(true)

    await findButton(wrapper, '取消全选').trigger('click')
    expect(wrapper.text()).toContain('已选 0 / 2')
    await findButton(wrapper, '全选可处理').trigger('click')
    expect(wrapper.text()).toContain('已选 2 / 2')

    await findButton(wrapper, '翻译选中（缺失+失败）').trigger('click')
    const dialog = wrapper.find('.translate-dialog')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('Show/S01E01.mkv')
    expect(dialog.text()).toContain('Show/S01E02.mkv')
  })

  it('keeps ignore scoped to selected missing files', async () => {
    const wrapper = await mountPage()

    await findButton(wrapper, '全选可处理').trigger('click')
    await findButton(wrapper, '忽略选中缺失').trigger('click')
    await flushPromises()

    const ignoreCall = fetchMock.mock.calls.find(([url, options]) => (
      url === '/api/library/coverage/ignores' && options?.method === 'POST'
    ))
    expect(ignoreCall).toBeTruthy()
    expect(ignoreCall![1].body.files).toEqual([{ path: 'Show/S01E01.mkv' }])
  })
})
