// @vitest-environment happy-dom
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import AutomationPage from '../automation.vue'

const toastAdd = vi.fn()
const routerReplace = vi.fn(async () => {})
const refresh = vi.fn(async () => {})
const fetchMock = vi.fn(async () => ({ ok: true }))

beforeAll(() => {
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('reactive', reactive)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('nextTick', nextTick)
  vi.stubGlobal('onMounted', onMounted)
  vi.stubGlobal('useHead', () => {})
  vi.stubGlobal('useToast', () => ({ add: toastAdd }))
  vi.stubGlobal('useRoute', () => ({ query: { tab: 'notifications' } }))
  vi.stubGlobal('useRouter', () => ({ replace: routerReplace }))
  vi.stubGlobal('useTimeZone', () => 'Asia/Shanghai')
  vi.stubGlobal('useRequestURL', () => new URL('http://localhost:3000'))
  vi.stubGlobal('useAppConfigData', () => ({ data: ref({}), refresh }))
  vi.stubGlobal('useWatchFoldersData', () => ({ data: ref({ folders: [] }), error: ref(null), refresh }))
  vi.stubGlobal('useFetch', () => ({ data: ref({}), error: ref(null), refresh }))
  vi.stubGlobal('$fetch', fetchMock)
})

const passthrough = (tag = 'div') => ({ template: `<${tag}><slot /></${tag}>` })

const stubs = {
  AppContainer: passthrough(),
  AppSubNav: passthrough(),
  AppStatusBadge: passthrough('span'),
  AutomationTokensPanel: true,
  PageHeader: { template: '<div><slot name="actions" /></div>' },
  UIcon: true,
  UTooltip: passthrough(),
  UFormField: { props: ['label'], template: '<label><slot name="label" />{{ label }}<slot /></label>' },
  UButton: {
    props: ['label', 'disabled'],
    emits: ['click'],
    template: '<button :disabled="disabled" @click="$emit(\'click\', $event)"><slot>{{ label }}</slot></button>'
  },
  UInput: {
    props: ['modelValue', 'type'],
    emits: ['update:modelValue', 'focus', 'click', 'keyup', 'select', 'blur'],
    template: '<input :value="modelValue" :type="type" @input="$emit(\'update:modelValue\', $event.target.value)" @focus="$emit(\'focus\', $event)" @click="$emit(\'click\', $event)" @keyup="$emit(\'keyup\', $event)" @select="$emit(\'select\', $event)" @blur="$emit(\'blur\', $event)" />'
  },
  UTextarea: {
    props: ['modelValue', 'rows'],
    emits: ['update:modelValue', 'focus', 'click', 'keyup', 'select', 'blur'],
    template: '<textarea :value="modelValue" :rows="rows" @input="$emit(\'update:modelValue\', $event.target.value)" @focus="$emit(\'focus\', $event)" @click="$emit(\'click\', $event)" @keyup="$emit(\'keyup\', $event)" @select="$emit(\'select\', $event)" @blur="$emit(\'blur\', $event)" />'
  },
  USelect: {
    props: ['modelValue', 'items'],
    emits: ['update:modelValue'],
    template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in (items || [])" :key="item.value" :value="item.value">{{ item.label }}</option></select>'
  },
  USelectMenu: passthrough(),
  USwitch: { template: '<button type="button" />' },
  UModal: {
    props: ['open', 'title', 'description'],
    template: '<div v-if="open"><h2>{{ title }}</h2><slot name="body" /><slot name="footer" /></div>'
  },
  USlideover: {
    props: ['open', 'title', 'description'],
    template: '<div v-if="open"><h2>{{ title }}</h2><slot name="body" /><slot name="footer" /></div>'
  }
}

async function mountPage() {
  const wrapper = mount({
    components: { AutomationPage },
    template: '<Suspense><AutomationPage /></Suspense>'
  }, { global: { stubs } })
  await flushPromises()
  return wrapper
}

async function openChannelModal(wrapper: Awaited<ReturnType<typeof mountPage>>) {
  const add = wrapper.findAll('button').find(button => button.text().trim() === '新增渠道')
  expect(add).toBeTruthy()
  await add!.trigger('click')
  await flushPromises()
}

function findButtonByText(wrapper: Awaited<ReturnType<typeof mountPage>>, text: string) {
  return wrapper.findAll('button').find(button => button.text().trim() === text)
}

function findSelectWithOption(wrapper: Awaited<ReturnType<typeof mountPage>>, value: string) {
  return wrapper.findAll('select').find(select => select.findAll('option').some(option => option.attributes('value') === value))
}

describe('automation notification template panel', () => {
  it('inserts common variables at the remembered caret and switches targets', async () => {
    const wrapper = await mountPage()
    await openChannelModal(wrapper)

    const body = wrapper.find('#notification-template-body')
    expect(body.exists()).toBe(true)
    ;(body.element as HTMLTextAreaElement).value = 'Hello world'
    await body.trigger('input')
    ;(body.element as HTMLTextAreaElement).setSelectionRange(5, 5)
    await body.trigger('select')

    await findButtonByText(wrapper, '{{event}}')!.trigger('click')
    await flushPromises()
    expect((body.element as HTMLTextAreaElement).value).toBe('Hello{{event}} world')

    const target = wrapper.find('select[aria-label="插入变量位置"]')
    ;(target.element as HTMLSelectElement).value = 'title'
    await target.trigger('change')

    const title = wrapper.find('#notification-template-title')
    ;(title.element as HTMLInputElement).value = 'A B'
    await title.trigger('input')
    ;(title.element as HTMLInputElement).setSelectionRange(2, 2)
    await title.trigger('select')

    await findButtonByText(wrapper, '{{task.fileName}}')!.trigger('click')
    await flushPromises()
    expect((title.element as HTMLInputElement).value).toBe('A {{task.fileName}}B')
    expect((body.element as HTMLTextAreaElement).value).toBe('Hello{{event}} world')
  })

  it('updates the live preview as template fields change', async () => {
    const wrapper = await mountPage()
    await openChannelModal(wrapper)

    const title = wrapper.find('#notification-template-title')
    ;(title.element as HTMLInputElement).value = '完成：{{task.fileName}}'
    await title.trigger('input')

    const body = wrapper.find('#notification-template-body')
    ;(body.element as HTMLTextAreaElement).value = '进度 {{task.progress}}% · {{batch.name}}'
    await body.trigger('input')
    await flushPromises()

    expect(wrapper.text()).toContain('完成：Demo.Show.S01E01.mkv')
    expect(wrapper.text()).toContain('进度 100% · ')

    const previewEvent = wrapper.find('select[aria-label="预览示例事件"]')
    ;(previewEvent.element as HTMLSelectElement).value = 'batch_completed'
    await previewEvent.trigger('change')
    await flushPromises()

    expect(wrapper.text()).toContain('进度 % · 秋季新番')
  })

  it('shows a clear JSON error in preview without blocking the form', async () => {
    const wrapper = await mountPage()
    await openChannelModal(wrapper)

    const type = findSelectWithOption(wrapper, 'webhook')
    expect(type).toBeTruthy()
    ;(type!.element as HTMLSelectElement).value = 'webhook'
    await type!.trigger('change')
    await flushPromises()

    const webhook = wrapper.find('#notification-template-webhook')
    expect(webhook.exists()).toBe(true)
    ;(webhook.element as HTMLTextAreaElement).value = '{"event":'
    await webhook.trigger('input')
    await flushPromises()

    expect(wrapper.text()).toContain('JSON 无效')
    expect(wrapper.find('button[aria-label="清空 Webhook JSON 模板"]').exists()).toBe(true)
  })
})
