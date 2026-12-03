// @vitest-environment happy-dom
import { computed, ref, watch } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import FileNodeItem from '../FileNodeItem.vue'

beforeAll(() => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('watch', watch)
})

const node = {
  name: 'Season 01',
  path: 'Shows/Demo/Season 01',
  rootId: 'default',
  isDir: true,
  loaded: true,
  hasChildren: true,
  children: [{ name: 'Demo.S01E01.mkv', path: 'Shows/Demo/Season 01/Demo.S01E01.mkv', rootId: 'default', isDir: false }]
}

const UCheckboxStub = { template: '<input type="checkbox" />', props: ['modelValue', 'disabled'] }
const UIconStub = { props: ['name', 'title'], template: '<i :data-name="name" :title="title"></i>' }

describe('FileNodeItem', () => {
  it('uses precomputed folder selection counts', () => {
    const wrapper = mount(FileNodeItem, {
      props: {
        node,
        selectable: true,
        selectedKeys: new Set<string>(),
        folderTotals: { 'default:Shows/Demo/Season 01': 3 },
        folderSelectedCounts: { 'default:Shows/Demo/Season 01': 2 },
        expandedKeys: []
      },
      global: { stubs: { UCheckbox: UCheckboxStub, UIcon: true } }
    })

    expect(wrapper.findComponent(UCheckboxStub).props('modelValue')).toBe('indeterminate')
  })

  it('marks the folder fully checked when counts match', () => {
    const wrapper = mount(FileNodeItem, {
      props: {
        node,
        selectable: true,
        selectedKeys: new Set<string>(),
        folderTotals: { 'default:Shows/Demo/Season 01': 2 },
        folderSelectedCounts: { 'default:Shows/Demo/Season 01': 2 },
        expandedKeys: []
      },
      global: { stubs: { UCheckbox: UCheckboxStub, UIcon: true } }
    })

    expect(wrapper.findComponent(UCheckboxStub).props('modelValue')).toBe(true)
  })

  it('uses stronger contrast for secondary path text', () => {
    const fileNode = { name: 'Demo.S01E01.mkv', path: 'Shows/Demo/Season 01/Demo.S01E01.mkv', rootId: 'default', isDir: false }
    const wrapper = mount(FileNodeItem, {
      props: {
        node: fileNode,
        depth: 2,
        expandedKeys: [],
        selectedKeys: new Set<string>()
      },
      global: { stubs: { UCheckbox: UCheckboxStub, UIcon: true } }
    })

    const pathText = wrapper.findAll('span').find(span => span.text() === fileNode.path)
    expect(pathText).toBeTruthy()
    expect(pathText!.classes()).toContain('text-gray-500')
    expect(pathText!.classes()).not.toContain('text-gray-400')
  })

  it('shows coverage status icons for files and folders', () => {
    const fileNode = {
      name: 'Demo.S01E01.mkv',
      path: 'Shows/Demo/Season 01/Demo.S01E01.mkv',
      rootId: 'default',
      isDir: false,
      coverage: { status: 'missing' }
    }
    const wrapper = mount(FileNodeItem, {
      props: {
        node: fileNode,
        expandedKeys: [],
        selectedKeys: new Set<string>(),
        coverageTargetLanguage: 'zh-CN'
      },
      global: { stubs: { UCheckbox: UCheckboxStub, UIcon: UIconStub } }
    })

    const icon = wrapper.findAll('i').find(item => item.attributes('data-name') === 'i-lucide-circle-dashed')
    expect(icon).toBeTruthy()
    expect(icon!.attributes('title')).toContain('缺失')

    const folderNode = {
      name: 'Season 01',
      path: 'Shows/Demo/Season 01',
      rootId: 'default',
      isDir: true,
      loaded: true,
      hasChildren: false,
      children: [],
      coverage: { status: 'audio', counts: { audio: 2 } }
    }
    const folderWrapper = mount(FileNodeItem, {
      props: {
        node: folderNode,
        expandedKeys: [],
        selectedKeys: new Set<string>(),
        coverageTargetLanguage: 'zh-CN'
      },
      global: { stubs: { UCheckbox: UCheckboxStub, UIcon: UIconStub } }
    })
    const folderIcon = folderWrapper.findAll('i').find(item => item.attributes('data-name') === 'i-lucide-audio-lines')
    expect(folderIcon).toBeTruthy()
    expect(folderIcon!.attributes('title')).toContain('中文音轨')
  })

  it('auto-expands matching folders while searching', () => {
    const wrapper = mount(FileNodeItem, {
      props: {
        node,
        expandedKeys: [],
        searchActive: true,
        selectedKeys: new Set<string>()
      },
      global: { stubs: { UCheckbox: UCheckboxStub, UIcon: true } }
    })

    expect(wrapper.find('[role="treeitem"]').attributes('aria-expanded')).toBe('true')
    expect(wrapper.text()).toContain('Demo.S01E01.mkv')
  })
})
