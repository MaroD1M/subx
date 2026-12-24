<template>
  <header class="mb-4 flex items-start gap-2.5">
    <UButton
      v-if="!hideBack"
      :to="backTo"
      icon="i-lucide-arrow-left"
      color="neutral"
      variant="soft"
      size="md"
      class="h-11 w-11 shrink-0 justify-center"
      :aria-label="backLabel"
      :title="backLabel"
    />
    <div class="min-w-0 flex-1 pt-0.5">
      <p v-if="eyebrow" class="app-meta mb-0.5 break-words">{{ eyebrow }}</p>
      <h1 class="whitespace-normal text-xl font-semibold leading-7 tracking-[-0.01em] text-gray-900 [overflow-wrap:anywhere] dark:text-gray-100">{{ title }}</h1>
      <p v-if="description" class="app-caption mt-1 whitespace-normal break-words [overflow-wrap:anywhere]">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="flex shrink-0 items-center gap-1.5 pt-0.5">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  title: string
  description?: string
  eyebrow?: string
  backTo?: string
  backLabel?: string
  hideBack?: boolean
}>(), {
  backTo: '/touch',
  backLabel: '返回',
  hideBack: false
})
</script>
