<template>
  <div
    :class="containerClass"
    :role="isSwitcher ? 'group' : 'tablist'"
    :aria-label="label"
    @keydown="onKeydown"
  >
    <button
      v-for="(item, index) in items"
      :id="`${resolvedId}-tab-${item.value}`"
      :key="item.value"
      :ref="element => setButtonRef(element, index)"
      type="button"
      :role="isSwitcher ? undefined : 'tab'"
      :aria-selected="isSwitcher ? undefined : modelValue === item.value"
      :aria-pressed="isSwitcher ? modelValue === item.value : undefined"
      :aria-controls="isSwitcher ? undefined : item.panelId"
      :tabindex="isSwitcher ? undefined : (modelValue === item.value ? 0 : -1)"
      :class="[tabClass(item.value), fill ? 'flex-1' : '']"
      @click="select(item.value)"
    >
      <UIcon v-if="item.icon" :name="item.icon" class="h-4 w-4 shrink-0" aria-hidden="true" />
      <span class="min-w-0 truncate">{{ item.label }}</span>
      <span v-if="item.badge !== undefined && item.badge !== '' && item.badge !== 0" class="app-pill" :class="badgeClass(item.badgeTone)">
        {{ item.badge }}
      </span>
      <slot name="item" :item="item" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'

export interface AppTabItem {
  label: string
  value: string
  icon?: string
  badge?: string | number
  badgeTone?: 'neutral' | 'primary' | 'warning' | 'danger'
  panelId?: string
}

const props = withDefaults(defineProps<{
  modelValue: string
  items: AppTabItem[]
  label: string
  variant?: 'segmented' | 'plain'
  size?: 'sm' | 'md'
  fill?: boolean
  scroll?: boolean
  semantics?: 'tabs' | 'switcher'
  idPrefix?: string
}>(), {
  variant: 'segmented',
  size: 'sm',
  fill: false,
  scroll: false,
  semantics: 'tabs',
  idPrefix: ''
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const uid = useId()
const resolvedId = computed(() => props.idPrefix || uid)
const isSwitcher = computed(() => props.semantics === 'switcher')
const buttons = ref<HTMLButtonElement[]>([])

function setButtonRef(element: unknown, index: number) {
  if (element instanceof HTMLButtonElement) buttons.value[index] = element
}

const containerClass = computed(() => {
  const base = props.variant === 'plain'
    ? 'flex items-center gap-1'
    : 'flex items-center gap-1 rounded-xl border border-gray-200/70 bg-gray-50/70 p-1 dark:border-gray-800 dark:bg-gray-900/40'
  return props.scroll ? `${base} overflow-x-auto` : base
})

function tabClass(value: string) {
  const active = props.modelValue === value
  const size = props.size === 'md' ? 'px-3 py-1.5 text-xs sm:text-sm' : 'px-2.5 py-1.5 text-xs'
  const activeClass = props.variant === 'plain'
    ? 'bg-primary-50 text-primary-700 dark:bg-primary-500/10 dark:text-primary-300'
    : 'bg-white text-primary-700 shadow-sm dark:bg-gray-950 dark:text-primary-400'
  const idleClass = 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
  return [
    'inline-flex min-w-0 items-center justify-center gap-1.5 rounded-lg font-medium transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/50',
    size,
    props.scroll ? 'shrink-0' : '',
    active ? activeClass : idleClass
  ].join(' ')
}

function badgeClass(tone: AppTabItem['badgeTone']) {
  if (tone === 'warning') return 'app-pill-warning'
  if (tone === 'danger') return 'app-pill-error'
  if (tone === 'primary') return 'app-pill-primary'
  return 'app-pill-neutral'
}

function select(value: string) {
  if (value !== props.modelValue) emit('update:modelValue', value)
}

async function focusByIndex(index: number) {
  await nextTick()
  buttons.value[index]?.focus()
}

function onKeydown(event: KeyboardEvent) {
  if (isSwitcher.value) return
  const current = props.items.findIndex(item => item.value === props.modelValue)
  if (current < 0 || !props.items.length) return
  let next = current
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % props.items.length
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + props.items.length) % props.items.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = props.items.length - 1
  else return
  event.preventDefault()
  const item = props.items[next]
  if (!item) return
  select(item.value)
  void focusByIndex(next)
}
</script>
