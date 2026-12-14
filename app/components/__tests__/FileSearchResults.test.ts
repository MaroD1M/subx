// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import FileSearchResults from '../FileSearchResults.vue'

const results = [
  { name: 'Demo.S01E01.mkv', path: 'Shows/Demo/Demo.S01E01.mkv', rootId: 'default', isDir: false },
  { name: 'Demo.S01E01.zh.srt', path: 'Shows/Demo/Demo.S01E01.zh.srt', rootId: 'default', isDir: false }
]

describe('FileSearchResults', () => {
  it('shows loading state', () => {
    const wrapper = mount(FileSearchResults, {
      props: { results: [], loading: true },
      global: { stubs: { UIcon: true, UCheckbox: true } }
    })

    expect(wrapper.find('.skeleton').exists()).toBe(true)
  })

  it('shows errors and truncation hints', () => {
    const wrapper = mount(FileSearchResults, {
      props: { results, error: '搜索失败', truncated: true },
      global: { stubs: { UIcon: true } }
    })
    expect(wrapper.text()).toContain('搜索失败')
  })

  it('renders results and emits selections', async () => {
    const wrapper = mount(FileSearchResults, {
      props: { results },
      global: { stubs: { UIcon: true } }
    })

    expect(wrapper.text()).toContain('Demo.S01E01.mkv')
    expect(wrapper.text()).toContain('Shows/Demo/Demo.S01E01.zh.srt')
    await wrapper.findAll('button')[0]!.trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual([results[0]])
  })

  it('renders selection checkboxes and emits toggle-select in batch mode', async () => {
    const wrapper = mount(FileSearchResults, {
      props: { results, selectable: true, selectedKeys: new Set([`default:${results[0]!.path}`]) },
      global: {
        stubs: {
          UIcon: true,
          UCheckbox: {
            props: ['modelValue'],
            emits: ['update:model-value'],
            template: '<button class="selection-checkbox" :data-checked="String(modelValue)" @click="$emit(\'update:model-value\', !modelValue)" />'
          }
        }
      }
    })

    const checkboxes = wrapper.findAll('.selection-checkbox')
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes[0]!.attributes('data-checked')).toBe('true')
    expect(checkboxes[1]!.attributes('data-checked')).toBe('false')

    await checkboxes[1]!.trigger('click')
    expect(wrapper.emitted('toggle-select')?.[0]).toEqual([results[1]])
  })

  it('uses stronger contrast for file path and type icon', () => {
    const wrapper = mount(FileSearchResults, {
      props: { results: [results[0]!] },
      global: { stubs: { UIcon: { props: ['name'], template: '<i :data-name="name" />' } } }
    })

    const pathText = wrapper.findAll('p').find(node => node.text() === results[0]!.path)
    expect(pathText?.classes()).toContain('text-gray-500')
    expect(wrapper.find('i[data-name="i-lucide-file-video"]').classes()).toContain('text-gray-500')
  })

  it('shows empty and truncated states together', () => {
    const wrapper = mount(FileSearchResults, {
      props: { results: [], truncated: true },
      global: { stubs: { UIcon: true } }
    })
    expect(wrapper.text()).toContain('整个媒体库中没有匹配的文件')
    expect(wrapper.text()).toContain('结果过多')
  })
})
