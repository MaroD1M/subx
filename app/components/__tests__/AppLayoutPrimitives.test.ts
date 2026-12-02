// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AppEmptyState from '../AppEmptyState.vue'
import AppSectionHeader from '../AppSectionHeader.vue'
import AppStatTile from '../AppStatTile.vue'

describe('AppEmptyState', () => {
  it('renders title, description and actions', () => {
    const wrapper = mount(AppEmptyState, {
      props: {
        icon: 'i-lucide-inbox',
        title: '暂无数据',
        description: '稍后再试'
      },
      slots: { actions: '<button>重试</button>' },
      global: { stubs: { UIcon: true } }
    })

    expect(wrapper.classes()).toContain('app-empty')
    expect(wrapper.text()).toContain('暂无数据')
    expect(wrapper.text()).toContain('稍后再试')
    expect(wrapper.find('button').text()).toBe('重试')
  })
})

describe('AppSectionHeader', () => {
  it('renders its title, description and actions slot', () => {
    const wrapper = mount(AppSectionHeader, {
      props: {
        title: '覆盖概览',
        description: '已完成 3 / 5',
        icon: 'i-lucide-list-checks'
      },
      slots: { actions: '<span>75%</span>' },
      global: { stubs: { UIcon: true } }
    })

    expect(wrapper.find('h2').text()).toBe('覆盖概览')
    expect(wrapper.text()).toContain('已完成 3 / 5')
    expect(wrapper.text()).toContain('75%')
  })
})

describe('AppStatTile', () => {
  it('renders the metric and applies the tone class', () => {
    const wrapper = mount(AppStatTile, {
      props: {
        label: '缺失',
        value: 4,
        hint: '优先处理',
        tone: 'danger'
      }
    })

    expect(wrapper.classes()).toContain('app-stat')
    expect(wrapper.classes()).not.toContain('app-stat-tile')
    expect(wrapper.classes()).toContain('app-tone-danger')
    expect(wrapper.text()).toContain('缺失')
    expect(wrapper.text()).toContain('4')
    expect(wrapper.text()).toContain('优先处理')
  })
})
