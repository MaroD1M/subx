<template>
  <div class="flex min-h-[3.25rem] items-center justify-between gap-3">
    <span class="min-w-0 flex-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ label }}</span>
    <div class="flex shrink-0 items-center gap-2">
      <input
        type="color"
        :value="colorValue"
        :disabled="disabled"
        :aria-label="`${label}选择器`"
        class="h-12 w-14 shrink-0 cursor-pointer rounded-xl border border-[color:var(--border-soft)] bg-transparent p-1 disabled:cursor-not-allowed disabled:opacity-50"
        @input="onPickerInput"
      >
      <input
        :value="draft"
        type="text"
        inputmode="text"
        :disabled="disabled"
        :aria-label="`${label}十六进制值`"
        class="touch-field shrink-0 font-mono text-sm uppercase" style="width: 7.25rem"
        @input="onTextInput"
        @blur="onBlur"
      >
    </div>
  </div>
</template>

<script setup lang="ts">
import { normalizeHexColor } from '../../composables/useUiPreferences'

const props = withDefaults(defineProps<{
  modelValue: string
  label: string
  disabled?: boolean
}>(), {
  disabled: false
})

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const draft = ref(props.modelValue)
const colorValue = computed(() => normalizeHexColor(draft.value) ?? normalizeHexColor(props.modelValue) ?? '#FFFFFF')

watch(() => props.modelValue, (value) => {
  const normalized = normalizeHexColor(value) ?? value
  if (normalizeHexColor(draft.value) !== normalized) draft.value = normalized
})

function onPickerInput(event: Event) {
  const value = (event.target as HTMLInputElement).value.toUpperCase()
  draft.value = value
  emit('update:modelValue', value)
}

function onTextInput(event: Event) {
  const value = (event.target as HTMLInputElement).value.trim()
  draft.value = value
  const normalized = normalizeHexColor(value)
  if (normalized) emit('update:modelValue', normalized.toUpperCase())
}

function onBlur() {
  draft.value = normalizeHexColor(draft.value)?.toUpperCase() ?? String(props.modelValue || '#FFFFFF').toUpperCase()
}
</script>
