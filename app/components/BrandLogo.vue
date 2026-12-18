<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 64 64"
    :role="label ? 'img' : undefined"
    :aria-label="label || undefined"
    :aria-hidden="label ? undefined : 'true'"
  >
    <rect width="64" height="64" rx="16" fill="var(--app-brand)" />
    <rect
      v-for="(bar, index) in BRAND_MARK_BARS"
      :key="index"
      :x="bar.x"
      :y="bar.y"
      :width="bar.width"
      :height="bar.height"
      :rx="bar.rx"
      fill="#ffffff"
      :opacity="bar.opacity"
    />
  </svg>
</template>

<script setup lang="ts">
import { BRAND_MARK_BARS } from '../utils/brandMark'

withDefaults(defineProps<{ label?: string }>(), {
  label: ''
})
</script>
