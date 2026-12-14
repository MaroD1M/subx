// @vitest-environment happy-dom
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import FileBrowser from '../FileBrowser.vue'
import FileNodeItem from '../FileNodeItem.vue'
import type { BatchFileOverride, FileNode } from '../../../types'
import { createSubtitleStyle } from '~~/shared/subtitleStyles'

const toastAdd = vi.fn()
const navigateTo = vi.fn()
const appConfig = ref({
  mediaRoots: [
    { id: 'movies', name: '电影库', path: '/media/movies', enabled: true, isDefault: true, order: 1 }
  ],
  stylePreset: 'default',
  targetLanguage: 'zh-CN',
  outputMode: 'translated',
  subtitleFormat: 'srt',
  subtitleStylePreset: 'bilingual_simple',
  bilingualLayout: 'translated_first'
})

const rootNodes = [
  {
    name: 'Show',
    path: 'Show',
    rootId: 'movies',
    isDir: true,
    loaded: false,
    hasChildren: true
  },
  {
    name: 'movie.mkv',
    path: 'movie.mkv',
    rootId: 'movies',
    isDir: false
  }
]

const expandedChildren = [
  {
    name: 'episode.mkv',
    path: 'Show/episode.mkv',
    rootId: 'movies',
    isDir: false
  }
]

const searchFiles = [
  { name: 'Found.S01E01.mkv', path: 'Show/Found.S01E01.mkv', rootId: 'movies', isDir: false }
]

async function defaultFetchMock(url: string, options: any = {}) {
  if (url === '/api/files') {
    if (options.query?.path === 'Show') return expandedChildren
    return rootNodes
  }
  if (url === '/api/files/search') {
    return { files: searchFiles, truncated: false }
  }
  if (url === '/api/tracks') {
    return {
      tracks: [{ index: 0, codec: 'subrip', language: 'zh', isSupported: true, isDefault: true }],
      audioTracks: []
    }
  }
  if (url === '/api/subtitle-content') {
    return { entries: [{ id: 1, startTime: '00:00:01,000', text: '你好' }], total: 1 }
  }
  if (url === '/api/files/scan') {
    return { files: [rootNodes[1]], truncated: false }
  }
  if (url === '/api/task') {
    return { taskIds: ['task-1'] }
  }
  return {}
}

const fetchMock = vi.fn(defaultFetchMock)
const storage: Record<string, string> = {}
const stateStore = new Map<string, ReturnType<typeof ref>>()

beforeAll(() => {
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('reactive', reactive)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('onMounted', onMounted)
  vi.stubGlobal('onBeforeUnmount', onBeforeUnmount)
  vi.stubGlobal('useState', (key: string, init?: () => unknown) => {
    if (!stateStore.has(key)) stateStore.set(key, ref(init ? init() : null))
    return stateStore.get(key)
  })
  vi.stubGlobal('useCookie', (_key: string, options?: { default?: () => unknown }) => ref(options?.default ? options.default() : null))
  vi.stubGlobal('useToast', () => ({ add: toastAdd }))
  vi.stubGlobal('useAppConfigData', () => ({ data: appConfig }))
  vi.stubGlobal('$fetch', fetchMock)
  vi.stubGlobal('useRequestFetch', () => fetchMock)
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string, value: string) => { storage[key] = String(value) },
    removeItem: (key: string) => { delete storage[key] },
    clear: () => { for (const key of Object.keys(storage)) delete storage[key] }
  })
})

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(defaultFetchMock)
  toastAdd.mockClear()
  navigateTo.mockClear()
  stateStore.clear()
  for (const key of Object.keys(storage)) delete storage[key]
})

const stubs = {
  UIcon: true,
  UBadge: { template: '<span><slot /></span>' },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    emits: ['click'],
    template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>'
  },
  UFormField: { template: '<div><slot /></div>' },
  UInput: {
    props: ['modelValue'],
    emits: ['update:model-value'],
    template: '<input :value="modelValue" @input="$emit(\'update:model-value\', $event.target.value)" />'
  },
  USelect: {
    props: ['modelValue', 'items'],
    template: '<div><span v-for="item in items" :key="item.value">{{ item.label }}</span></div>'
  },
  USwitch: { props: ['modelValue'], template: '<div />' },
  UTextarea: { props: ['modelValue'], template: '<div />' },
  UCheckbox: { props: ['modelValue', 'disabled'], template: '<input type="checkbox" />' },
  UPopover: { props: ['open'], template: '<div><slot /><slot name="content" /></div>' },
  SubtitleStyleEditor: true,
  UModal: { props: ['open'], template: '<div v-if="open"><slot name="content" /></div>' }
}

function mountBrowser() {
  return mount(
    { components: { FileBrowser }, template: '<Suspense><FileBrowser /></Suspense>' },
    { global: { stubs, components: { FileNodeItem } } }
  )
}

interface FileBrowserVm {
  useAsr: boolean
  batchMode: boolean
  deleteMode: 'single' | 'bulk'
  activeMobileTab: 'files' | 'settings'
  rightTab: 'tracks' | 'settings' | 'output'
  selectedFileKeys: Set<string>
  selectedFileMeta: Map<string, FileNode>
  options: Record<string, unknown>
  fileSelectionKey: (node: FileNode) => string
  toggleFileSelection: (node: FileNode) => void
  updateFileOverride: (key: string, patch: Partial<BatchFileOverride>) => void
  deleteNode: () => void
  confirmDeleteNode: () => Promise<void>
  startBatchTasks: () => Promise<void>
}

function findBrowser(wrapper: ReturnType<typeof mountBrowser>): { vm: FileBrowserVm } {
  return wrapper.findComponent(FileBrowser) as unknown as { vm: FileBrowserVm }
}

function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

afterEach(() => {
  vi.clearAllTimers()
})

describe('FileBrowser', () => {
  it('loads root directory from the mocked app config', async () => {
    const wrapper = mountBrowser()
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/files', { query: { rootId: 'movies' } })
    expect(wrapper.text()).toContain('电影库')
    expect(wrapper.text()).toContain('Show')
    expect(wrapper.text()).toContain('movie.mkv')
    wrapper.unmount()
  })

  it('expands a directory and loads its children on demand', async () => {
    const wrapper = mountBrowser()
    await flushPromises()

    const folder = wrapper.findAll('[role="treeitem"]').find(item => item.text().includes('Show'))
    expect(folder).toBeTruthy()
    await folder!.trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/files', { query: { rootId: 'movies', path: 'Show' } })
    expect(wrapper.text()).toContain('episode.mkv')
    expect(folder!.attributes('aria-expanded')).toBe('true')
    wrapper.unmount()
  })

  it('selects a video file and requests its tracks', async () => {
    const wrapper = mountBrowser()
    await flushPromises()

    const file = wrapper.findAll('[role="treeitem"]').find(item => item.text().includes('movie.mkv'))
    expect(file).toBeTruthy()
    await file!.trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/tracks', { query: { path: 'movie.mkv', rootId: 'movies' } })
    expect(wrapper.text()).toContain('字幕轨道：')
    expect(wrapper.text()).toContain('movie.mkv')
    wrapper.unmount()
  })

  it('advances the workflow hint as files and tracks become ready', async () => {
    const wrapper = mountBrowser()
    await flushPromises()

    const stepStates = () => wrapper.findAll('[aria-label="翻译流程"] [data-state]').map(step => step.attributes('data-state'))
    expect(stepStates()).toEqual(['current', 'upcoming', 'upcoming'])
    expect(wrapper.find('[aria-label="翻译流程"]').text()).toContain('选择视频或字幕')

    const file = wrapper.findAll('[role="treeitem"]').find(item => item.text().includes('movie.mkv'))
    await file!.trigger('click')
    await flushPromises()

    expect(stepStates()).toEqual(['done', 'done', 'current'])
    expect(wrapper.find('[aria-label="翻译流程"] [aria-current="step"]').attributes('data-state')).toBe('current')
    expect(wrapper.find('[aria-label="翻译流程"]').text()).toContain('开始翻译')
    wrapper.unmount()
  })

  it('keeps the track step current until a usable track is selectable', async () => {
    fetchMock.mockImplementation(async (url: string, options: any = {}) => {
      if (url === '/api/tracks') {
        return {
          tracks: [{ index: 0, codec: 'unknown_codec', language: 'fr', isSupported: false, isDefault: false }],
          audioTracks: []
        }
      }
      return defaultFetchMock(url, options)
    })

    const wrapper = mountBrowser()
    await flushPromises()

    const file = wrapper.findAll('[role="treeitem"]').find(item => item.text().includes('movie.mkv'))
    await file!.trigger('click')
    await flushPromises()

    const stepStates = wrapper.findAll('[aria-label="翻译流程"] [data-state]').map(step => step.attributes('data-state'))
    expect(stepStates).toEqual(['done', 'current', 'upcoming'])
    expect(wrapper.text()).toContain('请选择要翻译的字幕轨道。')
    wrapper.unmount()
  })

  it('renders subtitle tracks as a selectable grid with clear track markers', async () => {
    fetchMock.mockImplementation(async (url: string, options: any = {}) => {
      if (url === '/api/tracks') {
        return {
          tracks: [
            { index: 0, codec: 'subrip', language: 'zh', title: '中文字幕', isSupported: true, isDefault: true },
            { index: 1, codec: 'hdmv_pgs_subtitle', language: 'eng', title: 'PGS', isSupported: false, isDefault: false },
            { index: 2, codec: 'ass', language: 'ja', isSupported: true, isDefault: false, isForced: true },
            { index: 3, codec: 'unknown_codec', language: 'fr', isSupported: false, isDefault: false }
          ],
          audioTracks: []
        }
      }
      return defaultFetchMock(url, options)
    })

    const wrapper = mountBrowser()
    await flushPromises()

    const file = wrapper.findAll('[role="treeitem"]').find(item => item.text().includes('movie.mkv'))
    await file!.trigger('click')
    await flushPromises()

    const group = wrapper.find('[role="radiogroup"][aria-label="字幕轨道"]')
    expect(group.exists()).toBe(true)
    expect(group.classes()).toEqual(expect.arrayContaining([
      'grid',
      'grid-cols-1',
      'gap-1.5',
      'sm:grid-cols-2',
      'xl:grid-cols-3'
    ]))

    const trackButtons = group.findAll('[role="radio"]')
    expect(trackButtons).toHaveLength(4)
    expect(trackButtons[0]!.attributes('aria-checked')).toBe('true')
    expect(trackButtons[0]!.text()).toContain('#0')
    expect(trackButtons[0]!.text()).toContain('zh')
    expect(trackButtons[0]!.text()).toContain('subrip')
    expect(trackButtons[0]!.text()).toContain('默认')
    expect(trackButtons[1]!.attributes('disabled')).toBeDefined()
    expect(trackButtons[1]!.text()).toContain('OCR 未启用')
    expect(trackButtons[2]!.text()).toContain('强制')
    expect(trackButtons[3]!.attributes('disabled')).toBeDefined()
    expect(trackButtons[3]!.text()).toContain('不支持')

    await trackButtons[2]!.trigger('click')
    expect(trackButtons[2]!.attributes('aria-checked')).toBe('true')
    expect(trackButtons[0]!.attributes('aria-checked')).toBe('false')

    await trackButtons[1]!.trigger('click')
    expect(trackButtons[2]!.attributes('aria-checked')).toBe('true')
    wrapper.unmount()
  })

  it('renders audio tracks as a selectable grid while ASR is enabled', async () => {
    fetchMock.mockImplementation(async (url: string, options: any = {}): Promise<any> => {
      if (url === '/api/tracks') {
        return {
          tracks: [{ index: 0, codec: 'subrip', language: 'zh', isSupported: true, isDefault: true }],
          audioTracks: [
            { index: 2, codec: 'aac', language: 'jpn', title: 'Japanese', channels: 2, isDefault: true },
            { index: 3, codec: 'ac3', language: 'eng', title: 'English', channels: 6, isDefault: false }
          ]
        }
      }
      return defaultFetchMock(url, options)
    })

    const wrapper = mountBrowser()
    await flushPromises()

    const file = wrapper.findAll('[role="treeitem"]').find(item => item.text().includes('movie.mkv'))
    await file!.trigger('click')
    await flushPromises()

    const browser = findBrowser(wrapper)
    browser.vm.useAsr = true
    await flushPromises()

    const subtitleGroup = wrapper.find('[role="radiogroup"][aria-label="字幕轨道"]')
    expect(subtitleGroup.attributes('aria-disabled')).toBe('true')
    expect(subtitleGroup.classes()).not.toContain('opacity-60')
    expect(subtitleGroup.findAll('[role="radio"]').every(button => button.attributes('disabled') !== undefined)).toBe(true)

    const audioGroup = wrapper.find('[role="radiogroup"][aria-label="音频轨道"]')
    expect(audioGroup.exists()).toBe(true)
    expect(audioGroup.classes()).toEqual(expect.arrayContaining([
      'grid',
      'grid-cols-1',
      'gap-1.5',
      'sm:grid-cols-2',
      'xl:grid-cols-3'
    ]))

    const audioButtons = audioGroup.findAll('[role="radio"]')
    expect(audioButtons).toHaveLength(2)
    expect(audioButtons[0]!.attributes('aria-checked')).toBe('true')
    expect(audioButtons[0]!.text()).toContain('#2')
    expect(audioButtons[0]!.text()).toContain('jpn')
    expect(audioButtons[0]!.text()).toContain('aac')
    expect(audioButtons[0]!.text()).toContain('默认')
    expect(audioButtons[0]!.text()).toContain('2ch')

    await audioButtons[1]!.trigger('click')
    expect(audioButtons[1]!.attributes('aria-checked')).toBe('true')
    expect(audioButtons[0]!.attributes('aria-checked')).toBe('false')
    wrapper.unmount()
  })

  it('deletes every selected file in batch mode without requiring focus', async () => {
    const deleteBodies: any[] = []
    fetchMock.mockImplementation(async (url: string, options: any = {}): Promise<any> => {
      if (url === '/api/files/delete') {
        deleteBodies.push(options.body)
        return { success: true }
      }
      return defaultFetchMock(url, options)
    })

    const wrapper = mountBrowser()
    await flushPromises()
    const browser = findBrowser(wrapper).vm
    const first = { name: 'a.mkv', path: 'Show/a.mkv', rootId: 'movies', isDir: false }
    const second = { name: 'b.mkv', path: 'Show/b.mkv', rootId: 'movies', isDir: false }

    browser.batchMode = true
    browser.selectedFileKeys.add(browser.fileSelectionKey(first))
    browser.selectedFileKeys.add(browser.fileSelectionKey(second))
    browser.selectedFileMeta.set(browser.fileSelectionKey(first), first)
    browser.selectedFileMeta.set(browser.fileSelectionKey(second), second)

    browser.deleteNode()
    expect(browser.deleteMode).toBe('bulk')
    await browser.confirmDeleteNode()
    await flushPromises()

    expect(deleteBodies).toEqual([
      { path: 'Show/a.mkv', rootId: 'movies' },
      { path: 'Show/b.mkv', rootId: 'movies' }
    ])
    expect(browser.selectedFileKeys.size).toBe(0)
    expect(browser.selectedFileMeta.size).toBe(0)
    wrapper.unmount()
  })

  it('switches mobile users to the settings pane while keeping the tracks tab after selecting a video', async () => {
    const originalMatchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    })))
    try {
      const wrapper = mountBrowser()
      await flushPromises()

      const file = wrapper.findAll('[role="treeitem"]').find(item => item.text().includes('movie.mkv'))
      expect(file).toBeTruthy()
      await file!.trigger('click')
      await flushPromises()

      const browser = findBrowser(wrapper)
      expect(browser.vm.activeMobileTab).toBe('settings')
      expect(browser.vm.rightTab).toBe('tracks')
      wrapper.unmount()
    } finally {
      vi.stubGlobal('matchMedia', originalMatchMedia)
    }
  })

  it('keeps queue and direct start loading states separate', async () => {
    let resolveTask: (() => void) | undefined
    fetchMock.mockImplementation((url: string, options: any = {}) => {
      if (url === '/api/task') {
        return new Promise(resolve => {
          resolveTask = () => resolve({ taskIds: ['task-1'] })
        })
      }
      return defaultFetchMock(url, options)
    })

    const wrapper = mountBrowser()
    await flushPromises()

    const file = wrapper.findAll('[role="treeitem"]').find(item => item.text().includes('movie.mkv'))
    await file!.trigger('click')
    await flushPromises()

    const queueButton = wrapper.findAll('button').find(button => button.text() === '加入队列')
    expect(queueButton).toBeTruthy()
    await queueButton!.trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('正在加入队列...')
    expect(wrapper.text()).toContain('开始翻译')
    expect(wrapper.text()).not.toContain('正在创建任务...')

    resolveTask?.()
    await flushPromises()
    wrapper.unmount()
  })

  it('triggers a debounced server search after typing at least two characters', async () => {
    const wrapper = mountBrowser()
    await flushPromises()

    await wrapper.find('input').setValue('fo')
    await wait(350)
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/files/search', expect.objectContaining({
      query: { rootId: 'movies', q: 'fo', limit: 200 },
      signal: expect.any(AbortSignal)
    }))
    expect(wrapper.text()).toContain('Found.S01E01.mkv')
    wrapper.unmount()
  })

  it('aborts an in-flight server search when a new search starts', async () => {
    let firstSignal: AbortSignal | undefined
    fetchMock.mockImplementation(async (url: string, options: any = {}) => {
      if (url === '/api/files') return rootNodes
      if (url === '/api/files/search') {
        if (options.query?.q === 'fo') {
          firstSignal = options.signal as AbortSignal
          return await new Promise((_resolve, reject) => {
            options.signal?.addEventListener('abort', () => {
              const error: any = new Error('The operation was aborted')
              error.name = 'AbortError'
              reject(error)
            }, { once: true })
          })
        }
        return { files: [{ name: 'Second.mkv', path: 'Second.mkv', rootId: 'movies', isDir: false }], truncated: false }
      }
      return {}
    })

    const wrapper = mountBrowser()
    await flushPromises()

    await wrapper.find('input').setValue('fo')
    await wait(300)
    await flushPromises()
    expect(firstSignal).toBeTruthy()
    expect(firstSignal!.aborted).toBe(false)

    await wrapper.find('input').setValue('second')
    await wait(300)
    await flushPromises()

    expect(firstSignal!.aborted).toBe(true)
    expect(wrapper.text()).toContain('Second.mkv')
    expect(wrapper.text()).not.toContain('搜索失败')
    wrapper.unmount()
  })

  it('sends per-file overrides and keeps uncovered files inheriting batch defaults', async () => {
    const wrapper = mountBrowser()
    await flushPromises()

    const browser = findBrowser(wrapper)
    browser.vm.toggleFileSelection(rootNodes[1]!)
    browser.vm.toggleFileSelection(expandedChildren[0]!)
    await flushPromises()

    const movieKey = browser.vm.fileSelectionKey(rootNodes[1]!)
    const episodeKey = browser.vm.fileSelectionKey(expandedChildren[0]!)
    browser.vm.updateFileOverride(movieKey, {
      sourceType: 'embedded',
      trackIndex: 2,
      targetLanguage: 'en',
      outputMode: 'bilingual',
      stylePreset: 'custom',
      stylePrompt: 'movie prompt',
      subtitleFormat: 'ass',
      subtitleStylePreset: 'bilingual_simple',
      subtitleStyle: createSubtitleStyle('bilingual_simple', 'bilingual'),
      bilingualLayout: 'original_first'
    })
    browser.vm.updateFileOverride(episodeKey, {
      sourceType: 'asr',
      trackIndex: 1,
      subtitleFormat: 'vtt'
    })
    browser.vm.options.targetLanguage = 'ja'
    browser.vm.options.outputMode = 'bilingual'
    browser.vm.options.subtitleFormat = 'srt'
    browser.vm.options.bilingualLayout = 'original_first'
    browser.vm.options.stylePreset = 'default'

    await browser.vm.startBatchTasks()
    await flushPromises()

    const taskCall = fetchMock.mock.calls.find(call => call[0] === '/api/task')
    expect(taskCall).toBeTruthy()
    const payload = taskCall![1].body
    expect(payload.targetLanguage).toBe('ja')
    expect(payload.outputMode).toBe('bilingual')
    expect(payload.subtitleFormat).toBe('srt')
    expect(payload.bilingualLayout).toBe('original_first')
    expect(payload.files).toHaveLength(2)

    const movieEntry = payload.files.find((file: any) => file.path === 'movie.mkv')
    const episodeEntry = payload.files.find((file: any) => file.path === 'Show/episode.mkv')
    expect(movieEntry).toMatchObject({
      sourceType: 'embedded',
      trackIndex: 2,
      targetLanguage: 'en',
      outputMode: 'bilingual',
      stylePreset: 'custom',
      stylePrompt: 'movie prompt',
      subtitleFormat: 'ass',
      subtitleStylePreset: 'bilingual_simple',
      subtitleStyle: createSubtitleStyle('bilingual_simple', 'bilingual'),
      bilingualLayout: 'original_first'
    })
    expect(episodeEntry).toMatchObject({
      sourceType: 'asr',
      trackIndex: 1,
      subtitleFormat: 'vtt'
    })
    expect(episodeEntry.targetLanguage).toBeUndefined()
    expect(episodeEntry.outputMode).toBeUndefined()
    expect(episodeEntry.bilingualLayout).toBeUndefined()
    expect(navigateTo).toHaveBeenCalledWith('/history')
    wrapper.unmount()
  })

  it('toggles batch mode, collects selected files and launches batch tasks', async () => {
    const wrapper = mountBrowser()
    await flushPromises()

    const batchToggle = wrapper.findAll('button').find(button => button.text() === '多选')
    expect(batchToggle).toBeTruthy()
    await batchToggle!.trigger('click')
    await flushPromises()

    const nodeItems = wrapper.findAllComponents(FileNodeItem)
    const movieItem = nodeItems.find(item => item.props('node')?.name === 'movie.mkv')
    expect(movieItem).toBeTruthy()
    movieItem!.vm.$emit('toggle-select', movieItem!.props('node'))
    await flushPromises()

    expect(wrapper.text()).toContain('1 个文件')
    const launch = wrapper.findAll('button').find(button => button.text().includes('批量加入队列'))
    expect(launch).toBeTruthy()
    await launch!.trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/task', expect.objectContaining({ method: 'POST' }))
    expect(navigateTo).toHaveBeenCalledWith('/history')
    wrapper.unmount()
  })
})
