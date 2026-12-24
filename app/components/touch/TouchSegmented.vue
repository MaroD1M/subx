<template>
  <div
    role="group"
    :aria-label="label"
    class="grid gap-1.5 rounded-xl border border-[color:var(--border-soft)] bg-gray-50/80 p-1.5 dark:bg-gray-900/45"
    :style="{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }"
  >
    <button
      v-for="item in items"
      :key="item.value"
      type="button"
      :aria-pressed="modelValue === item.value"
      :disabled="item.disabled"
      class="min-h-11 min-w-0 rounded-lg px-1.5 py-2 text-center text-sm font-medium leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/50 disabled:opacity-45"
      :class="modelValue === item.value
        ? 'bg-white text-primary-800 shadow-sm dark:bg-gray-950 dark:text-primary-200'
        : 'text-gray-600 active:bg-white/70 dark:text-gray-300 dark:active:bg-gray-800/60'"
      @click="emit('update:modelValue', item.value)"
    >
      <span class="block whitespace-normal [overflow-wrap:anywhere]">{{ item.label }}</span>
      <span v-if="item.hint" class="mt-0.5 block whitespace-normal text-[11px] font-normal leading-4 opacity-70 [overflow-wrap:anywhere]">{{ item.hint }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  modelValue: string
  items: Array<{ label: string, value: string, hint?: string, disabled?: boolean }>
  label: string
}>()

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const columnCount = computed(() => {
  const count = props.items.length
  if (count <= 3) return Math.max(1, count)
  if (count === 4) return 2
  return 3
})
</script>
