// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import SettingsAppearanceSection from '../SettingsAppearanceSection.vue'
import { setCustomColor, setDensity, setFontSize, setThemePreset } from '../../composables/useUiPreferences'

const stubs = {
  SettingsSection: { props: ['title', 'description'], template: '<section><slot name="actions" /><slot /></section>' },
  UFormField: { props: ['label'], template: '<div>{{ label }}<slot /></div>' },
  UButton: {
    props: ['label'],
    emits: ['click'],
    template: '<button @click="$emit(\'click\')">{{ label }}</button>'
  },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue', 'blur'],
    template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" @blur="$emit(\'blur\', $event)" />'
  }
}

function mountSection() {
  return mount(SettingsAppearanceSection, { global: { stubs } })
}

describe('SettingsAppearanceSection', () => {
  beforeEach(() => {
    document.documentElement.classList.remove('density-compact')
    setDensity('comfortable')
    setFontSize('standard')
    setThemePreset('teal')
    setCustomColor('#14b8a6')
    setThemePreset('teal')
  })

  it('renders font size, theme presets and a preview', () => {
    const wrapper = mountSection()

    expect(wrapper.text()).toContain('字体大小')
    expect(wrapper.text()).toContain('主题色')
    expect(wrapper.text()).toContain('预览')
    expect(wrapper.findAll('button').some(button => button.text() === '紧凑')).toBe(true)
  })

  it('applies the selected font size to the root element', async () => {
    const wrapper = mountSection()
    const compact = wrapper.findAll('button').find(button => button.text() === '紧凑')

    await compact!.trigger('click')

    expect(document.documentElement.style.fontSize).toBe('15px')
  })

  it('applies a custom font size and keeps it within the supported range', async () => {
    const wrapper = mountSection()
    const range = wrapper.find('input[aria-label="自定义字体大小"]')

    await range.setValue('18')
    expect(document.documentElement.style.fontSize).toBe('18px')

    await range.setValue('30')
    expect(document.documentElement.style.fontSize).toBe('18px')
  })

  it('applies a preset theme color to the runtime palette', async () => {
    const wrapper = mountSection()
    const blue = wrapper.find('button[aria-label="主题色：蓝色"]')

    expect(blue.exists()).toBe(true)
    await blue.trigger('click')
    await wrapper.vm.$nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(document.documentElement.style.getPropertyValue('--color-primary-500')).toBe('#3b82f6')
    expect(document.documentElement.style.getPropertyValue('--ui-color-primary-700')).toBe('#1d4ed8')
  })

  it('applies a custom hex color', async () => {
    const wrapper = mountSection()
    const input = wrapper.find('input[aria-label="自定义主题色十六进制"]')

    await input.setValue('#2563eb')

    expect(document.documentElement.style.getPropertyValue('--color-primary-500')).toBe('#2563eb')
  })

  it('preserves a saved custom color across preset switches', async () => {
    setCustomColor('#707070')
    setThemePreset('amber')
    const wrapper = mountSection()
    const input = wrapper.find('input[aria-label="自定义主题色十六进制"]')
    expect((input.element as HTMLInputElement).value).toBe('#707070')

    await wrapper.find('button[aria-label="主题色：自定义"]').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(wrapper.find('button[aria-label="主题色：自定义"]').attributes('aria-pressed')).toBe('true')
    expect((input.element as HTMLInputElement).value).toBe('#707070')
    expect(document.documentElement.style.getPropertyValue('--color-primary-500')).toBe('#707070')
  })

  it('applies and clears compact density', async () => {
    const wrapper = mountSection()
    const compact = wrapper.findAll('button').find(button => button.text() === '紧凑密度')
    const comfortable = wrapper.findAll('button').find(button => button.text() === '标准密度')
    expect(compact).toBeTruthy()
    expect(comfortable).toBeTruthy()

    await compact!.trigger('click')
    expect(document.documentElement.classList.contains('density-compact')).toBe(true)

    await comfortable!.trigger('click')
    expect(document.documentElement.classList.contains('density-compact')).toBe(false)
  })

  it('ignores incomplete custom colors and restores the last valid value on blur', async () => {
    const wrapper = mountSection()
    const input = wrapper.find('input[aria-label="自定义主题色十六进制"]')
    const initial = document.documentElement.style.getPropertyValue('--color-primary-500')

    await input.setValue('#70')
    expect(document.documentElement.style.getPropertyValue('--color-primary-500')).toBe(initial)

    await input.trigger('blur')
    expect((input.element as HTMLInputElement).value).toBe('#14b8a6')
    expect(document.documentElement.style.getPropertyValue('--color-primary-500')).toBe(initial)
  })
})
