<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="label"
    :disabled="disabled"
    class="flex min-h-[3.25rem] w-full items-center justify-between gap-3 rounded-xl border border-[color:var(--border-subtle)] bg-[var(--surface-raised)] px-3.5 py-3 text-left transition-colors active:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-55 dark:active:bg-gray-900/60"
    @click="emit('update:modelValue', !modelValue)"
  >
    <span class="min-w-0">
      <span class="block text-sm font-medium text-gray-800 dark:text-gray-100">{{ label }}</span>
      <span v-if="description" class="app-caption mt-0.5 block">{{ description }}</span>
    </span>
    <span
      class="relative h-7 w-12 shrink-0 rounded-full border transition-colors"
      :class="modelValue ? 'border-primary-600 bg-primary-600' : 'border-gray-300 bg-gray-200 dark:border-gray-700 dark:bg-gray-800'"
      aria-hidden="true"
    >
      <span
        class="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform"
        :class="modelValue ? 'translate-x-[1.45rem]' : 'translate-x-0.5'"
      />
    </span>
  </button>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  modelValue: boolean
  label: string
  description?: string
  disabled?: boolean
}>(), {
  description: '',
  disabled: false
})

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
</script>
