<template>
  <div class="app-stat flex flex-col gap-1" :class="`app-tone-${tone}`">
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <p class="app-stat-label">{{ label }}</p>
        <p class="app-stat-value app-stat-tone-value" :class="[sizeClass, valueClass]">{{ value }}</p>
      </div>
      <span v-if="icon" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-50 dark:bg-gray-900/40" :class="iconClass">
        <UIcon :name="icon" class="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    </div>
    <p v-if="hint" class="app-meta">{{ hint }}</p>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

type StatTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info'

const props = withDefaults(defineProps<{
  label: string
  value: string | number
  hint?: string
  tone?: StatTone
  icon?: string
  iconClass?: string
  valueClass?: string
  size?: 'sm' | 'md'
}>(), {
  tone: 'neutral',
  icon: '',
  iconClass: '',
  valueClass: '',
  size: 'md'
})

const sizeClass = computed(() => props.size === 'sm' ? 'text-base leading-6' : '')
</script>
