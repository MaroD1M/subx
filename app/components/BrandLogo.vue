<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 64 64"
    :role="label ? 'img' : undefined"
    :aria-label="label || undefined"
    :aria-hidden="label ? undefined : 'true'"
  >
    <rect width="64" height="64" rx="16" fill="var(--ui-primary)" />
    <rect x="14" y="17" width="36" height="6" rx="3" fill="#ffffff" opacity="0.96" />
    <rect x="14" y="29" width="28" height="6" rx="3" fill="#ffffff" opacity="0.82" />
    <rect x="14" y="41" width="18" height="6" rx="3" fill="#ffffff" opacity="0.62" />
  </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ label?: string }>(), {
  label: ''
})
</script>
