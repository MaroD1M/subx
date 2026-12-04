<template>
  <button
    ref="triggerRef"
    type="button"
    class="group relative flex h-12 w-12 flex-col items-center justify-center rounded-full border border-gray-200/80 bg-white/95 shadow-lg backdrop-blur transition-all hover:-translate-x-1 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-gray-800 dark:bg-gray-950/95 lg:h-auto lg:w-12 lg:justify-start lg:gap-1.5 lg:rounded-l-2xl lg:rounded-r-none lg:border-r-0 lg:py-2.5"
    :aria-label="accessibleLabel"
    aria-haspopup="dialog"
    :aria-expanded="expanded"
    :aria-controls="panelId || undefined"
    @click="emit('click')"
    @focus="onFocus"
    @blur="onBlur"
    @pointerenter="onPointerEnter"
  >
    <span
      class="pointer-events-none absolute right-full top-1/2 mr-3 hidden w-56 -translate-y-1/2 rounded-lg border border-gray-200/80 bg-white/95 px-2.5 py-2 text-xs text-gray-600 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 dark:border-gray-800 dark:bg-gray-900/95 dark:text-gray-300 lg:block"
      :class="{ 'opacity-100': focusTooltipVisible }"
    >
      <slot name="tooltip">
        <span class="block font-semibold text-gray-800 dark:text-gray-100">{{ label }}</span>
      </slot>
    </span>
    <span class="relative flex h-8 w-8 items-center justify-center rounded-full">
      <template v-if="progress != null">
        <span class="absolute inset-0 rounded-full" :style="{ background: `conic-gradient(var(--ui-primary) ${progress}%, var(--surface-muted) 0)` }" />
        <span class="absolute inset-[2px] rounded-full bg-white dark:bg-gray-950" />
      </template>
      <span v-else class="absolute inset-0 rounded-lg bg-gray-100 dark:bg-gray-800" />
      <UIcon :name="icon" class="relative h-4 w-4 text-primary-700 dark:text-primary-300" />
      <span v-if="badge" class="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold" :class="badgeClass">{{ badge }}</span>
    </span>
    <span class="hidden text-[10px] font-semibold text-gray-600 dark:text-gray-300 lg:block">{{ label }}</span>
    <UIcon name="i-lucide-chevron-left" class="hidden h-3 w-3 text-gray-400 dark:text-gray-500 lg:block" />
  </button>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
const props = withDefaults(defineProps<{
  icon: string
  label: string
  accessibleLabel: string
  panelId?: string
  expanded?: boolean
  badge?: string | number
  badgeTone?: 'primary' | 'warning' | 'danger'
  progress?: number | null
}>(), {
  panelId: '',
  expanded: false,
  badge: '',
  badgeTone: 'primary',
  progress: null
})

const emit = defineEmits<{ click: [] }>()

const triggerRef = ref<HTMLButtonElement | null>(null)
const focusTooltipVisible = ref(false)
const suppressFocusTooltip = ref(false)
let suppressTimer: ReturnType<typeof setTimeout> | undefined

defineExpose({
  focus: () => triggerRef.value?.focus()
})

function clearSuppressTimer() {
  if (suppressTimer) {
    clearTimeout(suppressTimer)
    suppressTimer = undefined
  }
}

function onFocus() {
  focusTooltipVisible.value = !suppressFocusTooltip.value
}

function onBlur() {
  focusTooltipVisible.value = false
}

function onPointerEnter() {
  suppressFocusTooltip.value = false
  clearSuppressTimer()
}

watch(() => props.expanded, (open, wasOpen) => {
  if (wasOpen && !open) {
    suppressFocusTooltip.value = true
    focusTooltipVisible.value = false
    clearSuppressTimer()
    suppressTimer = setTimeout(() => {
      suppressFocusTooltip.value = false
      suppressTimer = undefined
    }, 400)
    nextTick(() => triggerRef.value?.focus())
  }
})

onBeforeUnmount(clearSuppressTimer)

const badgeClass = computed(() => {
  if (props.badgeTone === 'danger') return 'bg-[var(--app-danger-soft)] text-[var(--ui-error)]'
  if (props.badgeTone === 'warning') return 'bg-[var(--app-warning-soft)] text-[var(--ui-warning)]'
  return 'bg-[var(--app-primary-soft)] text-[var(--app-primary)]'
})
</script>
