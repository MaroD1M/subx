<template>
  <span class="app-pill whitespace-nowrap" :class="pillClass">
    {{ label || taskStatusLabel(status) }}
  </span>
</template>

<script setup lang="ts">
import { taskStatusLabel, taskStatusPillClass } from '~~/shared/taskStatus'

const props = defineProps<{
  status: string
  label?: string
}>()

const pillClass = computed(() => taskStatusPillClass(props.status))
</script>
