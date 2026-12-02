<template>
  <div
    class="app-empty flex flex-col items-center gap-2"
    :class="toneClass"
    :role="tone === 'error' ? 'alert' : undefined"
  >
    <UIcon v-if="icon" :name="icon" class="h-8 w-8" :class="iconClass" aria-hidden="true" />
    <p v-if="title" class="text-sm font-medium text-gray-700 dark:text-gray-200">{{ title }}</p>
    <p v-if="description" class="app-caption max-w-md">{{ description }}</p>
    <div v-if="$slots.actions" class="mt-1 flex flex-wrap items-center justify-center gap-2">
      <slot name="actions" />
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  icon?: string
  title?: string
  description?: string
  tone?: 'neutral' | 'error' | 'warning'
}>(), {
  tone: 'neutral'
})

const toneClass = computed(() => {
  if (props.tone === 'error') return 'border-[color:var(--app-danger-border)]'
  if (props.tone === 'warning') return 'border-[color:var(--app-warning-border)]'
  return ''
})

const iconClass = computed(() => {
  if (props.tone === 'error') return 'text-[var(--ui-error)]'
  if (props.tone === 'warning') return 'text-[var(--ui-warning)]'
  return 'text-gray-300 dark:text-gray-600'
})
</script>
