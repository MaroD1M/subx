<template>
  <div v-if="loading" class="flex min-h-[160px] items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
    <UIcon name="i-lucide-loader-2" class="h-4 w-4 animate-spin text-primary-500" />
    正在搜索整个媒体库...
  </div>
  <div v-else-if="error" class="app-info-banner app-info-error">
    {{ error }}
  </div>
  <template v-else>
    <div
      v-for="item in results"
      :key="itemKey(item)"
      class="flex w-full items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-primary-50 dark:hover:bg-primary-950/30"
    >
      <UCheckbox
        v-if="selectable"
        :model-value="selectedKeys?.has(itemKey(item)) || false"
        :aria-label="`选择 ${item.name}`"
        class="shrink-0"
        @click.stop
        @keydown.stop
        @update:model-value="emit('toggle-select', item)"
      />
      <button
        type="button"
        class="flex min-w-0 flex-1 items-center gap-3 text-left"
        :aria-selected="selectable ? selectedKeys?.has(itemKey(item)) : undefined"
        @click="emit('select', item)"
      >
        <UIcon :name="isSubtitle(item.name) ? 'i-lucide-file-text' : 'i-lucide-file-video'" class="h-4 w-4 shrink-0" :class="isSubtitle(item.name) ? 'text-primary-500' : 'text-gray-500'" />
        <UIcon
          v-if="item.coverage?.status"
          :name="coverageStatusIcon(item.coverage.status)"
          class="h-3.5 w-3.5 shrink-0"
          :class="coverageStatusIconClass(item.coverage.status)"
          :title="coverageStatusLabel(item.coverage.status, coverageTargetLanguage || 'zh-CN')"
          :aria-label="coverageStatusLabel(item.coverage.status, coverageTargetLanguage || 'zh-CN')"
        />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm text-gray-700 dark:text-gray-200">{{ item.name }}</p>
          <p class="truncate text-xs text-gray-500 dark:text-gray-400">{{ item.path }}</p>
        </div>
      </button>
    </div>
    <div v-if="!results.length" class="app-empty flex min-h-[160px] items-center justify-center text-center text-xs text-gray-500 dark:text-gray-400">
      整个媒体库中没有匹配的文件
    </div>
    <p v-if="truncated" class="app-text-warning px-3 py-2 text-xs">结果过多，仅显示前 {{ results.length }} 个匹配文件。</p>
  </template>
</template>

<script setup lang="ts">
import type { FileNode } from '~~/types'
import { coverageStatusIcon, coverageStatusIconClass, coverageStatusLabel } from '~~/shared/coverageStatus'

defineProps<{
  results: FileNode[]
  loading?: boolean
  error?: string
  truncated?: boolean
  selectable?: boolean
  selectedKeys?: Set<string>
  coverageTargetLanguage?: string
}>()

const emit = defineEmits<{
  select: [item: FileNode]
  'toggle-select': [item: FileNode]
}>()

function isSubtitle(name: string) {
  return /\.(srt|ass|ssa|vtt)$/i.test(String(name || ''))
}

function itemKey(item: FileNode) {
  return `${item.rootId || 'default'}:${item.path}`
}
</script>
