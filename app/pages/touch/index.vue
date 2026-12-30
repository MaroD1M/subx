<template>
  <div class="space-y-4" :class="batchMode ? 'pb-20' : ''">
    <TouchPageHeader
      title="选择文件"
      description="点选视频或外挂字幕，进入下一步配置并开始翻译"
      hide-back
    >
      <template #actions>
        <UButton
          :label="batchMode ? '完成' : '多选'"
          :icon="batchMode ? 'i-lucide-check' : 'i-lucide-check-square'"
          color="neutral"
          :variant="batchMode ? 'soft' : 'ghost'"
          size="md"
          class="min-h-11"
          :aria-label="batchMode ? '退出多选' : '多选文件'"
          @click="toggleBatchMode"
        />
        <UButton
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="soft"
          size="md"
          class="h-11 w-11 justify-center"
          :loading="loadingFiles"
          aria-label="刷新文件列表"
          title="刷新"
          @click="refreshFiles"
        />
      </template>
    </TouchPageHeader>

    <section class="touch-section space-y-3">
      <div v-if="rootItems.length" class="space-y-1.5">
        <label for="touch-root-select" class="text-xs font-medium text-gray-600 dark:text-gray-300">当前媒体库</label>
        <select id="touch-root-select" class="touch-field" :value="activeRootId" @change="onRootChange">
          <option v-for="item in rootItems" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
      </div>
      <div class="space-y-1.5">
        <label for="touch-search" class="text-xs font-medium text-gray-600 dark:text-gray-300">快速筛选</label>
        <div class="relative">
          <UIcon name="i-lucide-search" class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
          <input
            id="touch-search"
            v-model="searchQuery"
            type="search"
            class="touch-field pl-10"
            placeholder="例如：S01E01 / 中文字幕 / mkv"
            autocomplete="off"
            aria-label="快速筛选文件"
          >
        </div>
        <p v-if="searchQuery.trim()" class="app-caption">当前已加载目录中匹配 “{{ searchQuery.trim() }}”，可点击右上角刷新重新读取。</p>
      </div>
    </section>

    <section class="touch-section overflow-hidden p-2" aria-label="文件列表">
      <div v-if="loadingFiles && !displayNodes.length" class="space-y-2 p-1">
        <div v-for="index in 6" :key="index" class="skeleton h-14 w-full" />
      </div>

      <div v-else-if="isRootUnavailable" class="px-3 py-8 text-center">
        <UIcon name="i-lucide-circle-alert" class="mx-auto h-8 w-8 text-[color:var(--ui-warning)]" />
        <p class="mt-3 text-sm font-semibold">当前媒体库暂不可访问</p>
        <p class="app-caption mx-auto mt-1 max-w-sm break-all">{{ rootAccessMessage }}</p>
        <div class="mt-4 flex flex-wrap justify-center gap-2">
          <UButton label="重试" icon="i-lucide-refresh-cw" size="md" color="primary" variant="soft" :loading="loadingFiles" @click="loadRootNodes" />
          <UButton label="管理媒体库" icon="i-lucide-library-big" size="md" color="neutral" variant="soft" to="/media-libraries" />
        </div>
      </div>

      <div v-else-if="!displayNodes.length" class="px-3 py-8 text-center">
        <UIcon name="i-lucide-folder-search" class="mx-auto h-8 w-8 text-gray-400 dark:text-gray-500" />
        <p class="mt-3 text-sm font-semibold">{{ searchQuery.trim() ? '没有匹配的文件' : '当前媒体库暂无内容' }}</p>
        <p class="app-caption mt-1">{{ searchQuery.trim() ? '尝试换一个关键词，或清空筛选。' : '请确认挂载路径下存在视频或字幕文件。' }}</p>
        <UButton v-if="searchQuery.trim()" label="清空筛选" size="md" color="neutral" variant="soft" class="mt-4" @click="searchQuery = ''" />
      </div>

      <div v-else role="tree" aria-label="文件目录树" class="space-y-0.5">
        <TouchFileNode
          v-for="node in displayNodes"
          :key="`${node.rootId || activeRootId || 'default'}:${node.path}`"
          :node="node"
          :expanded-keys="expandedNodeKeys"
          :active-key="selectedNodeKey"
          :selectable="batchMode"
          :selected-keys="selectedFileKeys"
          :force-expand="Boolean(debouncedSearchQuery.trim())"
          :target-language="String(appConfig?.targetLanguage || 'zh-CN')"
          @toggle-dir="toggleDirectory"
          @select="openFile"
          @toggle-select="toggleSelection"
        />
      </div>
    </section>

    <div v-if="batchMode" class="rounded-xl border border-primary-100 bg-primary-50/60 p-3 text-xs leading-5 text-primary-800 dark:border-primary-900/40 dark:bg-primary-950/20 dark:text-primary-200">
      多选模式：点击视频或字幕文件加入批量队列，目录仍可正常展开浏览。
    </div>

    <div v-if="rootItems.length > 1" class="app-caption text-center">
      共 {{ rootItems.length }} 个媒体库，可随时在顶部切换
    </div>

    <div v-if="batchMode" class="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 border-t border-[color:var(--border-subtle)] bg-[var(--surface-raised)]/95 p-3 backdrop-blur">
      <div class="mx-auto flex max-w-3xl items-center gap-2 md:max-w-5xl lg:max-w-6xl">
        <span class="min-w-0 text-sm font-medium text-gray-700 dark:text-gray-200">已选 {{ selectedCount }} 项</span>
        <button
          v-if="selectedCount"
          type="button"
          class="min-h-11 rounded-lg px-3 text-xs font-medium text-gray-600 active:bg-gray-100 dark:text-gray-300 dark:active:bg-gray-800"
          @click="clearSelection"
        >
          清空
        </button>
        <UButton
          label="批量设置"
          icon="i-lucide-sliders-horizontal"
          color="primary"
          size="md"
          class="ml-auto min-h-11 justify-center"
          :disabled="!selectedCount || batchLaunching"
          @click="openBatchSettings"
        />
      </div>
    </div>

    <USlideover
      v-model:open="batchSettingsOpen"
      side="bottom"
      title="批量任务设置"
      :description="`已选 ${selectedCount} 个文件，以下设置将应用到本次批量任务`"
      :ui="{ content: 'max-h-[88dvh] w-full rounded-t-2xl' }"
    >
      <template #body>
        <div class="mx-auto w-full max-w-3xl space-y-4">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="space-y-1.5">
              <label for="touch-batch-name" class="text-xs font-medium text-gray-600 dark:text-gray-300">批次名称</label>
              <input id="touch-batch-name" v-model="batchForm.name" class="touch-field" placeholder="可选，例如：周末新番" aria-label="批次名称">
            </div>
            <div class="space-y-1.5">
              <label for="touch-batch-priority" class="text-xs font-medium text-gray-600 dark:text-gray-300">优先级</label>
              <input id="touch-batch-priority" v-model.number="batchForm.priority" type="number" min="-1000" max="1000" class="touch-field" aria-label="批次优先级">
            </div>
            <div class="space-y-1.5">
              <label for="touch-batch-schedule" class="text-xs font-medium text-gray-600 dark:text-gray-300">计划执行时间</label>
              <input id="touch-batch-schedule" v-model="batchForm.scheduledAt" type="datetime-local" class="touch-field" aria-label="计划执行时间">
            </div>
            <div class="space-y-1.5">
              <label for="touch-batch-retry" class="text-xs font-medium text-gray-600 dark:text-gray-300">失败重试</label>
              <select id="touch-batch-retry" v-model="batchForm.retryPreset" class="touch-field" aria-label="失败重试策略">
                <option v-for="item in batchRetryItems" :key="item.value" :value="item.value">{{ item.label }}</option>
              </select>
            </div>
          </div>
          <div class="space-y-1.5">
            <label for="touch-batch-language" class="text-xs font-medium text-gray-600 dark:text-gray-300">目标语言</label>
            <select id="touch-batch-language" v-model="batchForm.targetLanguage" class="touch-field" aria-label="目标语言">
              <option v-for="item in LANGUAGE_OPTIONS" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </div>
          <div>
            <p class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">输出模式</p>
            <TouchSegmented :model-value="batchForm.outputMode" :items="OUTPUT_MODE_OPTIONS" label="批次输出模式" @update:model-value="setBatchOutputMode" />
          </div>
          <div>
            <p class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">字幕格式</p>
            <TouchSegmented :model-value="batchForm.subtitleFormat" :items="SUBTITLE_FORMAT_OPTIONS" label="批次字幕格式" @update:model-value="setBatchSubtitleFormat" />
          </div>
          <div v-if="batchForm.outputMode === 'bilingual'">
            <p class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">双语布局</p>
            <TouchSegmented :model-value="batchForm.bilingualLayout" :items="BILINGUAL_LAYOUT_OPTIONS" label="批次双语布局" @update:model-value="setBatchBilingualLayout" />
          </div>
          <div class="space-y-1.5">
            <label for="touch-batch-style" class="text-xs font-medium text-gray-600 dark:text-gray-300">翻译风格</label>
            <select id="touch-batch-style" v-model="batchForm.stylePreset" class="touch-field" aria-label="翻译风格">
              <option v-for="item in batchStyleItems" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </div>
          <details class="rounded-xl border border-[color:var(--border-soft)] p-3">
            <summary class="cursor-pointer text-xs font-semibold text-gray-700 dark:text-gray-200">轨道策略</summary>
            <div class="mt-3 space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div class="space-y-1.5">
                  <label for="touch-batch-sub-lang" class="text-xs font-medium text-gray-600 dark:text-gray-300">字幕语言优先</label>
                  <select id="touch-batch-sub-lang" v-model="batchForm.subtitleLanguage" class="touch-field">
                    <option v-for="item in batchTrackLanguageOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
                  </select>
                </div>
                <div class="space-y-1.5">
                  <label for="touch-batch-audio-lang" class="text-xs font-medium text-gray-600 dark:text-gray-300">音轨语言优先</label>
                  <select id="touch-batch-audio-lang" v-model="batchForm.audioLanguage" class="touch-field">
                    <option v-for="item in batchTrackLanguageOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
                  </select>
                </div>
              </div>
              <TouchToggle v-model="batchForm.preferDefault" label="优先默认轨" description="存在默认字幕轨时优先使用" />
              <TouchToggle v-model="batchForm.allowForcedSubtitle" label="允许强制字幕轨" description="默认字幕轨优先策略下也接受强制轨" />
              <TouchToggle v-model="batchForm.fallbackToAsr" label="无字幕时自动语音识别" description="未找到可用字幕轨时回退到 ASR" />
            </div>
          </details>
          <TouchToggle v-model="batchForm.dedupeEpisodes" label="同集多版本自动去重" description="同一集存在多个版本时只保留一个最优候选" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full gap-2">
          <UButton label="取消" color="neutral" variant="ghost" size="md" class="min-h-12 flex-1 justify-center" @click="batchSettingsOpen = false" />
          <UButton :label="`创建 ${selectedCount} 个任务`" icon="i-lucide-list-plus" color="primary" size="md" class="min-h-12 flex-1 justify-center" :loading="batchLaunching" :disabled="!selectedCount || batchLaunching" @click="submitBatchTasks" />
        </div>
      </template>
    </USlideover>
  </div>
</template>

<script setup lang="ts">
import type { FileNode } from '~~/types'
import TouchPageHeader from '../../components/touch/TouchPageHeader.vue'
import TouchFileNode from '../../components/touch/TouchFileNode.vue'
import TouchSegmented from '../../components/touch/TouchSegmented.vue'
import TouchToggle from '../../components/touch/TouchToggle.vue'
import { useFileBrowserCoverage } from '../../composables/useFileBrowserCoverage'
import { useFileBrowserTree } from '../../composables/useFileBrowserTree'
import { useDebouncedRef } from '../../composables/useDebouncedRef'
import { buildBatchTaskPayload, collectSelectedFiles } from '~~/shared/fileBrowserBatch'
import { normalizeSubtitleStyle } from '~~/shared/subtitleStyles'
import { BILINGUAL_LAYOUT_OPTIONS, OUTPUT_MODE_OPTIONS, SUBTITLE_FORMAT_OPTIONS } from '~~/shared/taskLabels'
import { LANGUAGE_OPTIONS } from '~~/shared/languages'
import { STYLE_PRESETS } from '~~/shared/stylePresets'

useHead({ title: '选择文件 - SubX 触控端' })

const toast = useToast()
const requestFetch = useRequestFetch()
const { data: appConfig } = await useAppConfigData()
const activeRootId = ref<string>('')
const selectedNode = ref<FileNode | null>(null)
const batchMode = ref(false)
const selectedFileKeys = ref<Set<string>>(new Set())
const selectedFileMeta = ref<Map<string, FileNode>>(new Map())
const batchLaunching = ref(false)
const batchSettingsOpen = ref(false)
const selectedCount = computed(() => selectedFileKeys.value.size)
const batchRetryItems = [
  { label: '默认（3 次，指数退避）', value: 'default' },
  { label: '快速（2 次，约 30 秒）', value: 'quick' },
  { label: '持续（5 次，最长 10 分钟）', value: 'persistent' },
  { label: '不自动重试', value: 'off' }
]
const batchForm = reactive({
  name: '',
  priority: 0,
  scheduledAt: '',
  retryPreset: 'default',
  dedupeEpisodes: true,
  subtitleLanguage: 'auto',
  audioLanguage: 'auto',
  preferDefault: true,
  allowForcedSubtitle: false,
  fallbackToAsr: true,
  targetLanguage: 'zh-CN',
  outputMode: 'translated' as 'translated' | 'bilingual' | 'original',
  subtitleFormat: 'srt' as 'srt' | 'ass' | 'vtt' | 'ttml' | 'both',
  bilingualLayout: 'translated_first' as 'translated_first' | 'original_first',
  stylePreset: 'default'
})
const batchTrackLanguageOptions = [{ label: '自动', value: 'auto' }, ...LANGUAGE_OPTIONS]
const batchStyleItems = computed(() => {
  const custom = Array.isArray(appConfig.value?.customStylePresets) ? appConfig.value.customStylePresets : []
  return [...STYLE_PRESETS, ...custom].map(item => ({ label: item.name, value: item.id }))
})
const searchQuery = ref('')
const debouncedSearchQuery = useDebouncedRef(searchQuery, 150)
const coverage = useFileBrowserCoverage()

const {
  loadingFiles,
  rootItems,
  rootAccessMessage,
  isRootUnavailable,
  displayNodes,
  selectedNodeKey,
  expandedNodeKeys,
  toggleDirectory,
  loadRootNodes,
  handleRootChange,
  refreshFiles
} = useFileBrowserTree({
  appConfig,
  activeRootId,
  debouncedSearchQuery,
  selectedNode,
  requestFetch,
  toast,
  coverage,
  resetBeforeRootChange: () => {
    searchQuery.value = ''
    selectedNode.value = null
    clearSelection()
  },
  resetBeforeRefresh: () => {
    selectedNode.value = null
    clearSelection()
  }
})

function onRootChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  activeRootId.value = value
  void handleRootChange()
}

function openFile(node: FileNode) {
  const lower = String(node.name || '').toLowerCase()
  const supported = /\.(?:mkv|mp4|avi|webm|ts|m2ts|mts|mov|flv|wmv|mpg|mpeg|m4v|3gp|ogv|srt|vtt|ass|ssa)$/.test(lower)
  if (!supported) {
    toast.add({ title: '格式不支持', description: '请选择视频或外挂字幕文件。', color: 'warning' })
    return
  }
  selectedNode.value = node
  void navigateTo({
    path: '/touch/configure',
    query: {
      rootId: node.rootId || activeRootId.value || 'default',
      path: node.path
    }
  })
}

function selectionKey(node: FileNode) {
  return `${node.rootId || activeRootId.value || 'default'}:${node.path}`
}

function toggleBatchMode() {
  batchMode.value = !batchMode.value
  clearSelection()
}

function clearSelection() {
  selectedFileKeys.value = new Set()
  selectedFileMeta.value = new Map()
}

function toggleSelection(node: FileNode) {
  if (node.isDir) return
  const key = selectionKey(node)
  const nextKeys = new Set(selectedFileKeys.value)
  const nextMeta = new Map(selectedFileMeta.value)
  if (nextKeys.has(key)) {
    nextKeys.delete(key)
    nextMeta.delete(key)
  } else {
    nextKeys.add(key)
    nextMeta.set(key, node)
  }
  selectedFileKeys.value = nextKeys
  selectedFileMeta.value = nextMeta
}

function openBatchSettings() {
  if (!selectedCount.value) return
  const cfg: any = appConfig.value || {}
  batchForm.name = ''
  batchForm.priority = 0
  batchForm.scheduledAt = ''
  batchForm.retryPreset = 'default'
  batchForm.dedupeEpisodes = true
  batchForm.subtitleLanguage = 'auto'
  batchForm.audioLanguage = 'auto'
  batchForm.preferDefault = true
  batchForm.allowForcedSubtitle = false
  batchForm.fallbackToAsr = true
  batchForm.targetLanguage = cfg.targetLanguage || 'zh-CN'
  batchForm.outputMode = ['translated', 'bilingual', 'original'].includes(String(cfg.outputMode)) ? String(cfg.outputMode) as 'translated' | 'bilingual' | 'original' : 'translated'
  batchForm.subtitleFormat = ['srt', 'ass', 'vtt', 'ttml', 'both'].includes(String(cfg.subtitleFormat)) ? String(cfg.subtitleFormat) as 'srt' | 'ass' | 'vtt' | 'ttml' | 'both' : 'srt'
  batchForm.bilingualLayout = cfg.bilingualLayout === 'original_first' ? 'original_first' : 'translated_first'
  batchForm.stylePreset = cfg.stylePreset || 'default'
  batchSettingsOpen.value = true
}

function setBatchOutputMode(value: string) {
  if (value === 'translated' || value === 'bilingual' || value === 'original') batchForm.outputMode = value
}

function setBatchSubtitleFormat(value: string) {
  if (value === 'srt' || value === 'ass' || value === 'vtt' || value === 'ttml' || value === 'both') batchForm.subtitleFormat = value
}

function setBatchBilingualLayout(value: string) {
  if (value === 'translated_first' || value === 'original_first') batchForm.bilingualLayout = value
}

async function submitBatchTasks() {
  if (!selectedFileKeys.value.size || batchLaunching.value) return
  const files = collectSelectedFiles(selectedFileKeys.value, selectedFileMeta.value)
  if (!files.length) return
  const cfg: any = appConfig.value || {}
  const outputMode = batchForm.outputMode
  const subtitleStyle = normalizeSubtitleStyle(cfg.subtitleStyle || cfg.subtitleStylePreset || 'bilingual_simple', outputMode)
  const body = buildBatchTaskPayload({
    files,
    fallbackRootId: activeRootId.value,
    batchPolicy: {
      name: batchForm.name.trim(),
      priority: Number(batchForm.priority) || 0,
      scheduledAt: batchForm.scheduledAt || '',
      retryPreset: batchForm.retryPreset,
      dedupeEpisodes: batchForm.dedupeEpisodes,
      subtitleLanguage: batchForm.subtitleLanguage,
      audioLanguage: batchForm.audioLanguage,
      preferDefault: batchForm.preferDefault,
      allowForcedSubtitle: batchForm.allowForcedSubtitle,
      fallbackToAsr: batchForm.fallbackToAsr
    },
    options: {
      targetLanguage: batchForm.targetLanguage || 'zh-CN',
      outputMode,
      subtitleFormat: batchForm.subtitleFormat,
      subtitleStylePreset: subtitleStyle.presetId,
      subtitleStyle,
      bilingualLayout: batchForm.bilingualLayout,
      stylePreset: batchForm.stylePreset || 'default'
    }
  })
  batchLaunching.value = true
  try {
    const res: any = await $fetch('/api/task', { method: 'POST', body })
    const queued = Number(res?.taskIds?.length || files.length)
    toast.add({ title: '已加入队列', description: `已创建 ${queued} 个任务，可前往历史页查看进度`, color: 'success' })
    batchSettingsOpen.value = false
    batchMode.value = false
    clearSelection()
    await navigateTo('/touch/history')
  } catch (error: any) {
    toast.add({ title: '批量创建失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    batchLaunching.value = false
  }
}

</script>
