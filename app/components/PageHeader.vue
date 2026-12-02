<template>
  <div class="border-b border-[color:var(--border-soft)] pb-5">
    <UBreadcrumb v-if="breadcrumb?.length" :links="breadcrumb" class="mb-2" />
    <div class="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
      <div class="min-w-0 space-y-1.5">
        <h1 class="app-page-title">{{ title }}</h1>
        <p v-if="description" class="max-w-3xl text-sm leading-[22px] text-gray-500 dark:text-gray-400">{{ description }}</p>
        <slot />
      </div>
      <div v-if="$slots.actions" class="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  title: string
  description?: string
  breadcrumb?: Array<{ label: string, icon?: string, to?: string }>
}>()
</script>
