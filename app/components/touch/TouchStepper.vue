<template>
  <div class="flex min-h-[3.25rem] items-center justify-between gap-3">
    <div class="min-w-0">
      <p class="text-sm font-medium text-gray-800 dark:text-gray-100">{{ label }}</p>
      <p v-if="description" class="app-caption mt-0.5">{{ description }}</p>
    </div>
    <div class="flex shrink-0 items-center gap-1 rounded-xl border border-[color:var(--border-soft)] bg-gray-50/80 p-1 dark:bg-gray-900/50">
      <button
        type="button"
        class="flex h-11 w-11 items-center justify-center rounded-lg text-gray-700 transition-colors active:bg-white disabled:opacity-35 dark:text-gray-200 dark:active:bg-gray-800"
        :disabled="disabled || modelValue <= min"
        :aria-label="`减少${label}`"
        @click="adjust(-step)"
      >
        <UIcon name="i-lucide-minus" class="h-4 w-4" />
      </button>
      <span class="min-w-[3.75rem] text-center text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">
        {{ modelValue }}{{ suffix }}
      </span>
      <button
        type="button"
        class="flex h-11 w-11 items-center justify-center rounded-lg text-gray-700 transition-colors active:bg-white disabled:opacity-35 dark:text-gray-200 dark:active:bg-gray-800"
        :disabled="disabled || modelValue >= max"
        :aria-label="`增加${label}`"
        @click="adjust(step)"
      >
        <UIcon name="i-lucide-plus" class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  modelValue: number
  label: string
  description?: string
  min?: number
  max?: number
  step?: number
  suffix?: string
  disabled?: boolean
}>(), {
  description: '',
  min: 0,
  max: 100,
  step: 1,
  suffix: '',
  disabled: false
})

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

function adjust(delta: number) {
  const raw = Math.min(props.max, Math.max(props.min, Number(props.modelValue || 0) + delta))
  const precision = String(props.step).includes('.') ? String(props.step).split('.')[1]!.length : 0
  emit('update:modelValue', Number(raw.toFixed(precision)))
}
</script>
