<template>
  <div class="app-stat flex flex-col gap-1" :class="`app-tone-${tone}`">
    <p class="app-stat-label">{{ label }}</p>
    <p class="app-stat-value app-stat-tone-value">{{ value }}</p>
    <p v-if="hint" class="app-meta">{{ hint }}</p>
  </div>
</template>

<script setup lang="ts">
type StatTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info'

withDefaults(defineProps<{
  label: string
  value: string | number
  hint?: string
  tone?: StatTone
}>(), {
  tone: 'neutral'
})
</script>
