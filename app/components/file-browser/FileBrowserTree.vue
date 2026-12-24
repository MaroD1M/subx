<template>
  <div class="relative flex-1 min-h-0">
    <div class="pointer-events-none absolute left-0 right-0 top-0 z-10 hidden h-3 bg-gradient-to-b from-white/70 to-transparent dark:from-gray-900/65 lg:block" />
    <div class="pointer-events-none absolute bottom-0 left-0 right-0 z-10 hidden h-2 bg-gradient-to-t from-white/40 to-transparent dark:from-gray-900/45 lg:block" />
    <div role="tree" aria-label="文件目录树" class="custom-scrollbar space-y-1 pb-24 pr-1 lg:h-full lg:max-h-none lg:overflow-y-auto lg:pb-0">
      <template v-if="serverSearchActive">
        <FileSearchResults
          :results="serverSearchResults"
          :loading="serverSearchLoading"
          :error="serverSearchError"
          :truncated="serverSearchTruncated"
          :selectable="batchMode"
          :selected-keys="selectedFileKeys"
          :coverage-target-language="coverageTargetLanguage"
          @select="emit('select', $event)"
          @toggle-select="emit('toggle-select', $event)"
        />
      </template>
      <template v-else>
        <template v-for="node in displayNodes" :key="`${node.rootId || 'group'}:${node.path || node.name}`">
          <FileNodeItem
            :node="node"
            :selected-path="selectedNodeKey"
            :active-key="activeTreeKey"
            :expanded-keys="expandedNodeKeys"
            :selectable="batchMode"
            :selected-keys="selectedFileKeys"
            :folder-totals="folderVideoTotals"
            :folder-selected-counts="selectedFolderVideoCounts"
            :scanning-keys="folderScanningKeysArray"
            :search-active="searchActive"
            :coverage-target-language="coverageTargetLanguage"
            @select="emit('select', $event)"
            @toggle-dir="emit('toggle-dir', $event)"
            @toggle-select="emit('toggle-select', $event)"
          />
        </template>
        <div v-if="!loadingFiles && (!displayNodes || !displayNodes.length)" class="flex h-full min-h-[180px] items-center justify-center px-3 text-center">
          <div v-if="isRootUnavailable" class="space-y-3">
            <p class="text-sm font-medium app-text-warning">当前媒体库暂不可访问</p>
            <p class="max-w-xs text-xs text-neutral-400">{{ rootAccessMessage }}</p>
            <div class="flex flex-wrap items-center justify-center gap-2">
              <UButton label="管理媒体库" size="xs" color="primary" variant="soft" icon="i-lucide-library-big" to="/media-libraries" />
              <UButton label="刷新列表" size="xs" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="loadingFiles" @click="emit('refresh')" />
            </div>
          </div>
          <div v-else class="space-y-3">
            <p class="text-sm font-medium text-gray-600 dark:text-gray-300">当前媒体库暂无内容</p>
            <div class="flex flex-wrap items-center justify-center gap-2">
              <UButton label="刷新列表" size="xs" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="loadingFiles" @click="emit('refresh')" />
              <UButton label="管理媒体库" size="xs" color="primary" variant="soft" icon="i-lucide-library-big" to="/media-libraries" />
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { FileNode } from '~~/types'
import FileNodeItem from '../FileNodeItem.vue'
import FileSearchResults from '../FileSearchResults.vue'

defineProps<{
  displayNodes: FileNode[]
  loadingFiles: boolean
  selectedNodeKey: string
  activeTreeKey: string
  expandedNodeKeys: string[]
  selectedFileKeys: Set<string>
  folderVideoTotals: Record<string, number>
  selectedFolderVideoCounts: Record<string, number>
  folderScanningKeysArray: string[]
  batchMode: boolean
  searchActive: boolean
  coverageTargetLanguage: string
  isRootUnavailable: boolean
  rootAccessMessage: string
  serverSearchActive: boolean
  serverSearchResults: FileNode[]
  serverSearchLoading: boolean
  serverSearchError: string
  serverSearchTruncated: boolean
}>()

const emit = defineEmits<{
  select: [node: FileNode]
  'toggle-dir': [node: FileNode]
  'toggle-select': [node: FileNode]
  refresh: []
}>()
</script>
