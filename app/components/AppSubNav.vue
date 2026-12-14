<template>
  <AppTabs
    :model-value="modelValue"
    :items="items"
    :label="label || '分区导航'"
    semantics="switcher"
    scroll
    @update:model-value="emit('update:modelValue', $event)"
  />
</template>

<script setup lang="ts">
import AppTabs from './AppTabs.vue'

defineProps<{
  modelValue: string
  items: Array<{ label: string, value: string, icon?: string }>
  label?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()
</script>
