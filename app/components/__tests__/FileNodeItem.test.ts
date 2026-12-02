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
