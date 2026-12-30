<template>
  <div class="content-auto-node">
    <button
      type="button"
      class="flex min-h-[3.25rem] w-full items-center gap-2.5 rounded-xl py-2 pl-2 pr-3 text-left transition-colors active:bg-primary-50/70 dark:active:bg-primary-950/30"
      :class="isActive ? 'bg-primary-50/80 text-primary-800 dark:bg-primary-950/35 dark:text-primary-200' : 'text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-900/50'"
      :title="node.path || node.name"
      :aria-expanded="node.isDir ? isOpen : undefined"
      @click="onClick"
    >
      <span
        v-if="selectable && !node.isDir"
        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors"
        :class="selected ? 'border-primary-600 bg-primary-600 text-white dark:border-primary-400 dark:bg-primary-500' : 'border-gray-300 bg-white dark:border-gray-600 dark:bg-gray-900'"
        aria-hidden="true"
      >
        <UIcon v-if="selected" name="i-lucide-check" class="h-4 w-4" />
      </span>
      <UIcon
        v-if="node.isDir"
        :name="isOpen ? 'i-lucide-folder-open' : 'i-lucide-folder'"
        class="h-5 w-5 shrink-0"
        :class="isOpen ? 'text-primary-600 dark:text-primary-400' : 'text-gray-500 dark:text-gray-400'"
      />
      <UIcon v-else :name="fileIcon" class="h-5 w-5 shrink-0 text-gray-500 dark:text-gray-400" />
      <span class="min-w-0 flex-1 py-0.5">
        <span class="block whitespace-normal text-sm font-medium leading-5 [overflow-wrap:anywhere]">{{ node.name }}</span>
      </span>
      <UIcon
        v-if="coverageInfo"
        :name="coverageInfo.icon"
        class="h-4 w-4 shrink-0"
        :class="coverageInfo.iconClass"
        :title="coverageInfo.title"
        :aria-label="coverageInfo.title"
      />
      <UIcon
        v-if="node.isDir"
        name="i-lucide-chevron-right"
        class="h-4 w-4 shrink-0 text-gray-400 transition-transform dark:text-gray-500"
        :class="{ 'rotate-90': isOpen }"
      />
    </button>

    <div v-if="node.isDir && isOpen" class="ml-2 space-y-0.5 border-l border-gray-100 pl-0.5 dark:border-gray-800">
      <div v-if="node.hasChildren && !node.loaded" class="px-4 py-3 text-xs text-gray-500 dark:text-gray-400">正在加载目录...</div>
      <div v-else-if="node.loaded && !children.length" class="px-4 py-3 text-xs text-gray-500 dark:text-gray-400">空目录</div>
      <TouchFileNode
        v-for="child in children"
        :key="`${child.rootId || 'default'}:${child.path}`"
        :node="child"
        :expanded-keys="expandedKeys"
        :active-key="activeKey"
        :selectable="selectable"
        :selected-keys="selectedKeys"
        :force-expand="forceExpand"
        :target-language="targetLanguage"
        @select="$emit('select', $event)"
        @toggle-dir="$emit('toggle-dir', $event)"
        @toggle-select="$emit('toggle-select', $event)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import type { FileNode } from '~~/types'
import { coverageStatusIcon, coverageStatusIconClass, coverageStatusLabel, type CoverageStatus } from '~~/shared/coverageStatus'

const props = withDefaults(defineProps<{
  node: FileNode
  expandedKeys?: string[]
  activeKey?: string
  selectable?: boolean
  selectedKeys?: Set<string>
  forceExpand?: boolean
  targetLanguage?: string
}>(), {
  expandedKeys: () => [],
  activeKey: '',
  selectable: false,
  selectedKeys: () => new Set<string>(),
  forceExpand: false,
  targetLanguage: 'zh-CN'
})

const emit = defineEmits<{
  select: [node: FileNode]
  'toggle-dir': [node: FileNode]
  'toggle-select': [node: FileNode]
}>()

const nodeKey = computed(() => `${props.node.rootId || 'default'}:${props.node.path || ''}`)
const selected = computed(() => !props.node.isDir && props.selectedKeys.has(nodeKey.value))
const isOpen = computed(() => Boolean(props.node.isDir && (props.forceExpand || props.expandedKeys.includes(nodeKey.value))))
const children = computed(() => props.node.children || [])
const isActive = computed(() => Boolean(props.activeKey && props.activeKey === nodeKey.value))

const fileIcon = computed(() => {
  const name = String(props.node.name || '').toLowerCase()
  if (/\.(srt|vtt|ass|ssa)$/.test(name)) return 'i-lucide-file-text'
  if (/\.(mkv|mp4|avi|webm|mov|ts|m2ts|mts)$/.test(name)) return 'i-lucide-file-video'
  return 'i-lucide-file'
})

const coverageInfo = computed(() => {
  const coverage = props.node.coverage
  if (!coverage?.status) return null
  const status = coverage.status as CoverageStatus
  return {
    icon: coverageStatusIcon(status),
    iconClass: coverageStatusIconClass(status),
    title: coverageStatusLabel(status, props.targetLanguage || 'zh-CN')
  }
})

function onClick() {
  if (props.node.isDir) emit('toggle-dir', props.node)
  else if (props.selectable) emit('toggle-select', props.node)
  else emit('select', props.node)
}
</script>
