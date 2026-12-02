// @vitest-environment happy-dom
import { computed, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import IndexPage from '../index.vue'

const config = ref<any>(null)

beforeAll(() => {
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useHead', () => {})
  vi.stubGlobal('useAppConfigData', () => ({ data: config }))
})

beforeEach(() => {
  config.value = null
})

const stubs = {
  AppContainer: { template: '<div><slot /></div>' },
  PageHeader: true,
  FileBrowser: { template: '<div data-testid="file-browser" />' },
  UButton: { props: ['label'], template: '<button>{{ label }}</button>' },
  UIcon: true
}

async function mountPage() {
  const wrapper = mount(
    { components: { IndexPage }, template: '<Suspense><IndexPage /></Suspense>' },
    { global: { stubs } }
  )
  await flushPromises()
  return wrapper
}

describe('home setup card', () => {
  it('stays hidden once a media library and AI connection are configured', async () => {
    config.value = {
      mediaRoots: [{ id: 'movies', name: '电影库', path: '/media/movies', enabled: true }],
      apiKey: 'sk-configured'
    }

    const wrapper = await mountPage()

    expect(wrapper.text()).not.toContain('开始使用 SubX')
    expect(wrapper.find('[data-testid="file-browser"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('only lists the setup action that is actually missing', async () => {
    config.value = { mediaRoots: [], apiKey: 'sk-configured' }

    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('开始使用 SubX')
    expect(wrapper.text()).toContain('缺少媒体库')
    expect(wrapper.text()).toContain('添加媒体库')
    expect(wrapper.text()).not.toContain('缺少 AI 连接')
    expect(wrapper.text()).not.toContain('配置 AI 连接')
    wrapper.unmount()
  })

  it('does not flash setup prompts before config has loaded', async () => {
    const wrapper = await mountPage()

    expect(wrapper.text()).not.toContain('开始使用 SubX')
    wrapper.unmount()
  })
})
