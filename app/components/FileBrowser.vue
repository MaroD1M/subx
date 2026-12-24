<template>
  <div ref="layoutRef" class="relative flex min-h-[320px] scroll-mt-20 flex-col gap-3 rounded-lg border border-gray-200/80 bg-white p-3 shadow-sm dark:border-gray-800 dark:bg-gray-950/60 sm:min-h-[420px] sm:p-4 lg:min-h-0 lg:flex-row lg:gap-3.5 lg:overflow-hidden">
    <div v-if="resizeMode" class="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full bg-gray-900/85 px-2.5 py-1 text-xs font-medium text-white shadow-lg">
      {{ resizeHint }}
    </div>

    <div
      v-if="showSettingsPane"
      class="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-30 -mx-1 bg-white/95 px-1 py-1.5 backdrop-blur dark:bg-gray-950/95 lg:hidden"
    >
      <AppTabs
        :model-value="activeMobileTab"
        :items="mobileTabItems"
        label="文件与设置"
        semantics="switcher"
        fill
        @update:model-value="handleMobileTabChange"
      />
    </div>

    <div
      class="app-card flex min-h-0 min-w-0 flex-col overflow-hidden p-3 stagger-fade-in"
      :class="[activeMobileTab === 'files' ? 'flex' : 'hidden lg:flex', showSettingsPane ? 'lg:w-[var(--left-pane-width)]' : 'lg:w-full']"
      :style="{ '--left-pane-width': `${leftPaneWidth}%` }"
    >
      <div class="mb-3.5 shrink-0 space-y-3 border-b border-gray-100/90 pb-3 dark:border-gray-800/70">
        <div class="app-toolbar">
          <div class="flex min-w-0 items-center gap-2">
            <UIcon name="i-lucide-folder" class="h-5 w-5 shrink-0 text-primary-700" />
            <div class="min-w-0">
              <h3 class="app-section-title">文件浏览器</h3>
            </div>
          </div>
          <div class="app-toolbar-row sm:justify-end" role="toolbar" aria-label="文件浏览器操作">
            <UButton label="媒体库" icon="i-lucide-library-big" color="neutral" variant="soft" size="xs" to="/media-libraries" />
            <UButton label="刷新" icon="i-lucide-refresh-cw" color="neutral" variant="soft" size="xs" :loading="loadingFiles" @click="refreshFiles" title="刷新文件" />
            <UButton :label="batchMode ? '退出多选' : '多选'" icon="i-lucide-check-square" color="neutral" :variant="batchMode ? 'soft' : 'ghost'" size="xs" @click="toggleBatchMode" />
            <UButton v-if="batchMode" :label="selectedFileCount ? `批量加入队列 (${selectedFileCount})` : '批量加入队列'" icon="i-lucide-list-plus" color="primary" variant="soft" size="xs" :disabled="!selectedFileCount" :loading="batchLaunching" @click="startBatchTasks" />
            <UButton v-if="batchMode && selectedFileCount" label="清空选择" icon="i-lucide-x" color="neutral" variant="ghost" size="xs" @click="clearFileSelection" />
            <UPopover :content="{ align: 'end' }">
              <UButton label="文件操作" icon="i-lucide-ellipsis" color="neutral" variant="ghost" size="xs" title="收起目录、新建、重命名或删除" />
              <template #content>
                <div class="w-48 space-y-1 p-2">
                  <UButton label="收起目录" icon="i-lucide-panel-left-close" color="neutral" variant="ghost" size="xs" class="w-full justify-start" title="收起全部目录" @click="collapseAllDirectories" />
                  <UButton label="新建文件夹" icon="i-lucide-folder-plus" color="neutral" variant="ghost" size="xs" class="w-full justify-start" @click="createFolder" />
                  <UButton label="重命名" icon="i-lucide-pencil" color="neutral" variant="ghost" size="xs" class="w-full justify-start" :disabled="!selectedNode || !canMutateSelected" @click="renameNode" />
                  <UButton :label="deleteLabel" icon="i-lucide-trash-2" color="error" variant="ghost" size="xs" class="w-full justify-start" :disabled="!canDeleteSelection" @click="deleteNode" />
                </div>
              </template>
            </UPopover>
          </div>
        </div>

        <div class="grid grid-cols-1 items-end gap-2 lg:grid-cols-[minmax(180px,220px)_minmax(0,1fr)]">
          <UFormField label="当前媒体库" class="min-w-0">
            <USelect v-model="activeRootId" :items="rootItems" class="w-full" :disabled="!rootItems.length" @update:model-value="handleRootChange" />
          </UFormField>
          <UFormField label="快速筛选" class="min-w-0">
            <UInput ref="fileSearchInput" v-model="searchQuery" icon="i-lucide-search" placeholder="例如：S01E01 / 中文字幕 / mkv" class="w-full" aria-label="快速筛选" />
          </UFormField>
        </div>
        <div v-if="coverageLegend.length" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400" aria-label="覆盖状态图例">
          <span v-for="item in coverageLegend" :key="item.status" class="inline-flex items-center gap-1" :title="item.label">
            <UIcon :name="item.icon" class="h-3.5 w-3.5 shrink-0" :class="item.iconClass" />
            <span class="hidden sm:inline">{{ item.label }}</span>
          </span>
        </div>
      </div>

      <div v-if="searchQuery" class="mb-3 flex justify-end">
        <UButton label="清除筛选" size="xs" color="neutral" variant="ghost" icon="i-lucide-x" @click="searchQuery = ''" />
      </div>

      <FileBrowserBatchBar
        v-if="batchMode"
        :policy="batchPolicy"
        :retry-preset-options="batchRetryPresetOptions"
        :track-language-options="trackLanguageOptions"
        :selected-file-count="selectedFileCount"
      />

      <FileBrowserTree
        :display-nodes="displayNodes"
        :loading-files="loadingFiles"
        :selected-node-key="selectedNodeKey"
        :active-tree-key="activeTreeKey"
        :expanded-node-keys="expandedNodeKeys"
        :selected-file-keys="selectedFileKeys"
        :folder-video-totals="folderVideoTotals"
        :selected-folder-video-counts="selectedFolderVideoCounts"
        :folder-scanning-keys-array="folderScanningKeysArray"
        :batch-mode="batchMode"
        :search-active="Boolean(debouncedSearchQuery.trim())"
        :coverage-target-language="String(appConfig?.targetLanguage || 'zh-CN')"
        :is-root-unavailable="isRootUnavailable"
        :root-access-message="rootAccessMessage"
        :server-search-active="serverSearchActive"
        :server-search-results="serverSearchResults"
        :server-search-loading="serverSearchLoading"
        :server-search-error="serverSearchError"
        :server-search-truncated="serverSearchTruncated"
        @select="onSelect"
        @toggle-dir="toggleDirectory"
        @toggle-select="toggleFileSelection"
        @refresh="refreshFiles"
      />
    </div>

    <div
      v-if="showSettingsPane"
      class="relative hidden w-2 cursor-col-resize touch-none rounded-full bg-gray-200/80 transition-colors after:absolute after:inset-y-0 after:-inset-x-2 hover:bg-primary-300 focus-ring dark:bg-gray-700/80 dark:hover:bg-primary-700 lg:block"
      :class="{ 'bg-primary-400 dark:bg-primary-600': resizeMode === 'main' }"
      title="拖动调整左右分区宽度；聚焦后按左右方向键微调"
      aria-label="调整左右分栏宽度"
      role="separator"
      aria-orientation="vertical"
      :aria-valuemin="34"
      :aria-valuemax="66"
      :aria-valuenow="Math.round(leftPaneWidth)"
      tabindex="0"
      @pointerdown.prevent="resizeMode = 'main'"
      @keydown="handleSplitterKeydown"
    />

    <div v-if="showSettingsPane" class="app-card flex min-w-0 flex-1 flex-col stagger-fade-in lg:overflow-hidden" :class="activeMobileTab === 'settings' ? 'flex' : 'hidden lg:flex'" style="animation-delay: 70ms;">
      <div class="flex shrink-0 items-center justify-between gap-2 border-b border-gray-100/90 px-3 py-2 dark:border-gray-800/70">
        <div class="min-w-0">
          <p class="app-section-title">当前文件与设置</p>
          <p class="app-meta mt-0.5 truncate">确认轨道和输出设置后开始翻译</p>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <UButton label="文件列表" icon="i-lucide-arrow-left" size="xs" color="neutral" variant="soft" class="lg:hidden" @click="switchMobileTab('files')" />
          <UButton label="恢复默认宽度" size="xs" variant="ghost" color="neutral" icon="i-lucide-rotate-ccw" class="hidden lg:inline-flex" @click="resetLayout" />
        </div>
      </div>

      <FileBrowserBatchPanel
        v-if="batchMode"
        v-model:override-source-type="overrideSourceType"
        v-model:override-track-index="overrideTrackIndex"
        v-model:override-subtitle-language="overrideSubtitleLanguage"
        v-model:override-audio-language="overrideAudioLanguage"
        v-model:override-target-language="overrideTargetLanguage"
        v-model:override-output-mode="overrideOutputMode"
        v-model:override-subtitle-format="overrideSubtitleFormat"
        v-model:override-bilingual-layout="overrideBilingualLayout"
        v-model:override-style-preset="overrideStylePreset"
        v-model:override-subtitle-style="overrideSubtitleStyle"
        :selected-file-count="selectedFileCount"
        :grouped-selected-files="groupedSelectedFiles"
        :file-overrides="fileOverrides"
        :override-edit-key="overrideEditKey"
        :current-override-file="currentOverrideFile"
        :override-tracks-loading="overrideTracksLoading"
        :override-tracks-error="overrideTracksError"
        :override-source-options="overrideSourceOptions"
        :override-track-options="overrideTrackOptions"
        :override-audio-track-options="overrideAudioTrackOptions"
        :track-language-options="trackLanguageOptions"
        :style-options="styleOptions"
        :output-mode-items="outputModeItems"
        :subtitle-format-items="subtitleFormatItems"
        :bilingual-layout-items="bilingualLayoutItems"
        :options="options"
        :helpers="batchHelpers"
        @clear-selection="clearFileSelection"
        @close-override="closeFileOverride"
        @apply-current-override-to-group="applyCurrentOverrideToGroup"
        @update-override-subtitle-style="updateOverrideSubtitleStyle"
        @update-subtitle-style="updateSubtitleStyle"
      />

      <div v-if="batchMode" class="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 flex shrink-0 items-center gap-2 rounded-b-[var(--radius-card)] border-t border-gray-200/85 bg-white/95 px-3 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur dark:border-gray-800/80 dark:bg-gray-900/90 lg:static lg:bottom-auto lg:rounded-none lg:shadow-sm">
        <UButton
          label="继续选文件"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="soft"
          size="sm"
          class="justify-center lg:hidden"
          @click="switchMobileTab('files')"
        />
        <UButton
          :label="selectedFileCount ? `批量加入队列 (${selectedFileCount})` : '批量加入队列'"
          icon="i-lucide-list-plus"
          color="primary"
          size="sm"
          class="flex-1 justify-center"
          :disabled="!selectedFileCount"
          :loading="batchLaunching"
          @click="startBatchTasks"
        />
      </div>

      <div v-else-if="selectedFile" class="flex min-h-0 flex-1 flex-col lg:overflow-hidden">
        <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 custom-scrollbar">
          <div class="app-stat flex items-start gap-2.5">
            <UIcon :name="isSubtitleFile ? 'i-lucide-file-text' : 'i-lucide-video'" class="mt-0.5 h-5 w-5 shrink-0 app-text-info" />
            <div class="min-w-0 flex-1">
              <h3 class="app-section-title truncate" :title="selectedFile.name">{{ isSubtitleFile ? '字幕文件已就绪：' : '字幕轨道：' }}{{ selectedFile.name }}</h3>
              <p class="app-meta truncate" :title="selectedFile.path">{{ selectedFile.rootName || activeRootName }} · {{ selectedFile.path }}</p>
            </div>
            <div class="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
              <UBadge v-if="isSubtitleFile" color="primary" variant="subtle" size="sm">外挂字幕</UBadge>
              <UBadge v-else-if="useAsr" color="primary" variant="subtle" size="sm">语音识别</UBadge>
              <UBadge v-else-if="selectedTrackIndex !== null" color="neutral" variant="subtle" size="sm">轨道 #{{ selectedTrackIndex }}</UBadge>
            </div>
          </div>

          <AppTabs
            :model-value="rightTab"
            :items="rightTabItems"
            label="当前文件与设置"
            id-prefix="filebrowser-right"
            size="sm"
            fill
            @update:model-value="handleRightTabChange"
          />
          <FileBrowserTrackPanel
            v-if="rightTab === 'tracks'"
            id="filebrowser-right-panel-tracks"
            role="tabpanel"
            aria-labelledby="filebrowser-right-tab-tracks"
            v-model:selected-track-index="selectedTrackIndex"
            v-model:selected-audio-track-index="selectedAudioTrackIndex"
            v-model:use-asr="useAsr"
            :is-subtitle-file="isSubtitleFile"
            :pending-subtitle="pendingSubtitle"
            :subtitle-content-error="subtitleContentError"
            :subtitle-preview="subtitlePreview"
            :total-subtitle-entries="totalSubtitleEntries"
            :pending-tracks="pendingTracks"
            :tracks-load-error="tracksLoadError"
            :tracks="tracks"
            :track-options="trackOptions"
            :audio-tracks="audioTracks"
            :audio-track-options="audioTrackOptions"
            :bitmap-tracks="bitmapTracks"
            :has-supported-subtitle="hasSupportedSubtitle"
            :app-config="appConfig"
            :asr-hint="asrHint"
            @retry="retrySelectedLoad"
          />

          <FileBrowserTranslationPanel
            v-if="rightTab === 'settings'"
            id="filebrowser-right-panel-settings"
            role="tabpanel"
            aria-labelledby="filebrowser-right-tab-settings"
            :simple-mode="simpleMode"
            :options="options"
            :style-options="styleOptions"
            :current-style="currentStyle"
            :show-series-memory="showSeriesMemory"
            :series-profile="seriesProfile"
            :series-profile-loading="seriesProfileLoading"
            :series-autofill-suppressed="seriesAutofillSuppressed"
            :series-inferred-title="seriesInferredTitle"
            :metadata-searching="metadataSearching"
            :metadata-clearing="metadataClearing"
            @open-series-memory="openSeriesMemoryDialog"
            @open-metadata="openMetadataSearch"
            @clear-metadata="clearMetadataFields"
          />

          <FileBrowserOutputPanel
            v-if="rightTab === 'output'"
            id="filebrowser-right-panel-output"
            role="tabpanel"
            aria-labelledby="filebrowser-right-tab-output"
            :simple-mode="simpleMode"
            :options="options"
            :output-mode-items="outputModeItems"
            :subtitle-format-items="subtitleFormatItems"
            :bilingual-layout-items="bilingualLayoutItems"
            :subtitle-preview-source="subtitlePreviewSource"
            @update-subtitle-style="updateSubtitleStyle"
          />
        </div>

        <FileBrowserActionBar
          :launching="launching"
          :can-start-task="canStartTask"
          :start-disabled-reason="startDisabledReason"
          :output-mode="String(options.outputMode)"
          @queue="startTask(true)"
          @start="startTask(false)"
        />
      </div>

      <div v-else class="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 text-center sm:px-6">
        <div class="w-full max-w-md space-y-5">
          <div class="mx-auto w-fit rounded-xl bg-primary-50 p-3.5 dark:bg-primary-500/10">
            <UIcon name="i-lucide-file-video-2" class="h-9 w-9 text-primary-600 dark:text-primary-400" />
          </div>
          <div class="space-y-1.5">
            <h4 class="text-base font-semibold text-gray-800 dark:text-gray-100">选择视频或字幕开始</h4>
            <p class="app-caption">在左侧文件列表中选择视频或外挂字幕，右侧会自动加载轨道与翻译设置。</p>
          </div>
          <ol class="space-y-2 rounded-xl border border-[color:var(--border-subtle)] bg-gray-50/60 p-3 text-left dark:bg-gray-900/40" aria-label="开始步骤">
            <li v-for="(step, index) in emptyGuideSteps" :key="step" class="flex items-start gap-2.5 text-xs leading-5 text-gray-600 dark:text-gray-300">
              <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary-50 text-[11px] font-semibold text-primary-700 dark:bg-primary-950/50 dark:text-primary-300">{{ index + 1 }}</span>
              <span>{{ step }}</span>
            </li>
          </ol>
          <div class="flex flex-wrap items-center justify-center gap-2">
            <UButton label="定位到文件列表" icon="i-lucide-search" size="sm" color="primary" variant="soft" @click="focusFileSearch" />
            <UButton v-if="!hasMediaRootConfig" label="配置媒体库" icon="i-lucide-library-big" size="sm" color="neutral" variant="ghost" to="/media-libraries" />
            <UButton v-if="!hasApiKeyConfig" label="配置 AI 连接" icon="i-lucide-key-round" size="sm" color="neutral" variant="ghost" to="/settings?tab=ai" />
          </div>
        </div>
      </div>
    </div>


    <FileBrowserDialogs
      v-model:folder-open="folderDialogOpen"
      v-model:folder-value="folderDialogValue"
      v-model:delete-open="deleteDialogOpen"
      v-model:series-open="seriesMemoryOpen"
      v-model:metadata-open="metadataSearchOpen"
      v-model:metadata-query="metadataSearchQuery"
      :folder-mode="folderDialogMode"
      :folder-loading="folderDialogLoading"
      :active-root-path="activeRootPath"
      :selected-node-name="selectedNode?.name || '-'"
      :delete-target-label="deleteTargetLabel"
      :delete-mode="deleteMode"
      :bulk-delete-preview="bulkDeletePreview"
      :delete-loading="deleteDialogLoading"
      :series-display-title="seriesProfile?.title || seriesInferredTitle || selectedFile?.name || '当前视频'"
      :series-form="seriesForm"
      :series-glossary-rows="seriesGlossaryRows"
      :series-saving="seriesSaving"
      :metadata-searching="metadataSearching"
      @submit-folder="submitFolderDialog"
      @close-folder="closeFolderDialog()"
      @confirm-delete="confirmDeleteNode"
      @add-glossary-row="addSeriesGlossaryRow"
      @remove-glossary-row="removeSeriesGlossaryRow"
      @save-series="saveSeriesMemory"
      @search-metadata="searchMetadata"
    />

    <FileBrowserWorkflowDock v-model:open="workflowPopoverOpen" :raised="activeMobileTab === 'settings' && (batchMode || Boolean(selectedFile))" />
  </div>
</template>

<script setup lang="ts">
import { formatDateTime } from '~~/shared/time'
import { defineAsyncComponent, nextTick } from 'vue'
import { LANGUAGE_OPTIONS } from '~~/shared/languages'
import {
  buildNodeKey,
  computeFolderTotalsFromScan,
  computeSelectedFolderVideoCounts,
  fileSelectionKey as sharedFileSelectionKey,
  findNodeByPath,
  folderSelectionTotal,
  getAncestorKeys,
  groupKeyForFile as sharedGroupKeyForFile,
  groupLabelForFile as sharedGroupLabelForFile,
  groupSelectedFiles,
  isVideoSelectionKey,
  updateNodeTree
} from '~~/shared/fileBrowserSelection'
import { buildBatchTaskPayload, collectSelectedFiles } from '~~/shared/fileBrowserBatch'
import { isBitmapCodec } from '~~/shared/codec'
import type { FileNode } from '~~/types'
import AppTabs from './AppTabs.vue'
import FileBrowserDialogs from './file-browser/FileBrowserDialogs.vue'
import FileBrowserTrackPanel from './file-browser/FileBrowserTrackPanel.vue'
import FileBrowserTranslationPanel from './file-browser/FileBrowserTranslationPanel.vue'
import FileBrowserOutputPanel from './file-browser/FileBrowserOutputPanel.vue'
import FileBrowserActionBar from './file-browser/FileBrowserActionBar.vue'
import FileBrowserBatchPanel from './file-browser/FileBrowserBatchPanel.vue'
import FileBrowserBatchBar from './file-browser/FileBrowserBatchBar.vue'
import FileBrowserTree from './file-browser/FileBrowserTree.vue'
import FileBrowserWorkflowDock from './file-browser/FileBrowserWorkflowDock.vue'
import { useSimpleMode } from '../composables/useSimpleMode'
import { useFileBrowserCoverage } from '../composables/useFileBrowserCoverage'
import { useFileBrowserSearch } from '../composables/useFileBrowserSearch'
import { useFileBrowserTree } from '../composables/useFileBrowserTree'
import { useFileBrowserLayout } from '../composables/useFileBrowserLayout'
import { useFileBrowserTaskLaunch } from '../composables/useFileBrowserTaskLaunch'
import { useFileBrowserSeriesMemory } from '../composables/useFileBrowserSeriesMemory'
import { useFileBrowserBatchOverrides } from '../composables/useFileBrowserBatchOverrides'
import { useFileBrowserFileOperations } from '../composables/useFileBrowserFileOperations'
import { useFileBrowserMedia } from '../composables/useFileBrowserMedia'
import { clientWarn } from '../utils/clientLog'

const SubtitleStyleEditor = defineAsyncComponent(() => import('./SubtitleStyleEditor.vue'))

const toast = useToast()
const { data: appConfig } = await useAppConfigData()
const requestFetch = useRequestFetch()
const { simpleMode } = useSimpleMode()
const { coverageIndex, loadCoverageIndex, applyCoverageToNodes, getCoverageLegend } = useFileBrowserCoverage()
const activeRootId = ref<string>('')
const {
  searchQuery,
  debouncedSearchQuery,
  serverSearchResults,
  serverSearchLoading,
  serverSearchError,
  serverSearchTruncated,
  serverSearchActive,
  resetSearch
} = useFileBrowserSearch(activeRootId, applyCoverageToNodes)
const selectedFile = ref<FileNode | null>(null)
const emptyGuideSteps = [
  '选择左侧媒体库并展开目录',
  '选中视频或外挂字幕，确认轨道与输出设置',
  '点击底部“开始翻译”或“加入队列”'
]
const hasApiKeyConfig = computed(() => Boolean(String(appConfig.value?.apiKey || '').trim()))
const hasMediaRootConfig = computed(() => {
  const roots = Array.isArray(appConfig.value?.mediaRoots) ? appConfig.value.mediaRoots : []
  return roots.some((root: any) => root?.enabled !== false && root?.name && root?.path)
})
const activeMobileTab = ref<'files' | 'settings'>('files')
const rightTab = ref<'tracks' | 'settings' | 'output'>('tracks')

const mobileTabItems = [
  { label: '文件', value: 'files' },
  { label: '翻译设置', value: 'settings' }
]
const rightTabItems = [
  { label: '字幕与轨道', value: 'tracks', panelId: 'filebrowser-right-panel-tracks' },
  { label: '翻译设置', value: 'settings', panelId: 'filebrowser-right-panel-settings' },
  { label: '字幕输出', value: 'output', panelId: 'filebrowser-right-panel-output' }
]

function handleMobileTabChange(value: string) {
  if (value === 'files' || value === 'settings') switchMobileTab(value)
}

function handleRightTabChange(value: string) {
  if (value === 'tracks' || value === 'settings' || value === 'output') rightTab.value = value
}

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function scrollBrowserToTop() {
  if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') return
  const el = layoutRef.value
  if (!el || typeof el.getBoundingClientRect !== 'function') return
  const top = Math.max(0, el.getBoundingClientRect().top + (window.scrollY || 0) - 72)
  window.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

let savedFilesScrollY = 0

function switchMobileTab(tab: 'files' | 'settings') {
  const changing = tab !== activeMobileTab.value
  if (changing && isMobileLayout() && activeMobileTab.value === 'files' && typeof window !== 'undefined') {
    savedFilesScrollY = Number(window.scrollY || 0)
  }
  activeMobileTab.value = tab
  if (tab === 'settings') rightTab.value = 'settings'
  if (!changing || !isMobileLayout()) return
  void nextTick(() => {
    if (tab === 'files' && savedFilesScrollY > 0 && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: savedFilesScrollY, behavior: 'auto' })
      return
    }
    if (tab === 'settings') scrollBrowserToTop()
  })
}

function isMobileLayout() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(max-width: 1023px)').matches
}
const batchMode = ref(false)
const batchPolicy = reactive({
  name: '',
  priority: 0,
  scheduledAt: '',
  retryPreset: 'default',
  dedupeEpisodes: true,
  subtitleLanguage: 'auto',
  audioLanguage: 'auto',
  preferDefault: true,
  allowForcedSubtitle: false,
  fallbackToAsr: true
})
const batchRetryPresetOptions = [
  { label: '默认（3 次，指数退避）', value: 'default' },
  { label: '快速（2 次，约 30 秒）', value: 'quick' },
  { label: '持续（5 次，最长 10 分钟）', value: 'persistent' },
  { label: '不自动重试', value: 'off' }
]
const trackLanguageOptions = [
  { label: '不指定（默认轨优先）', value: 'auto' },
  { label: '中文优先', value: 'zh' },
  { label: '英文优先', value: 'en' },
  { label: '日文优先', value: 'ja' },
  { label: '韩文优先', value: 'ko' }
]
const selectedNode = ref<FileNode | null>(null)
const { layoutRef, leftPaneWidth, resizeMode, showSettingsPane, resizeHint, handleSplitterKeydown, resetLayout } = useFileBrowserLayout()
const selectedFileKeys = ref<Set<string>>(new Set())
const selectedFileMeta = ref<Map<string, FileNode>>(new Map())
const selectedFileCount = computed(() => selectedFileKeys.value.size)
const selectedFolderVideoCounts = computed<Record<string, number>>(() => computeSelectedFolderVideoCounts(selectedFileKeys.value))
const folderVideoTotals = ref<Record<string, number>>({})
const folderScanningKeys = ref<Set<string>>(new Set())
const folderScanningKeysArray = computed(() => Array.from(folderScanningKeys.value))
const selectionGeneration = ref(0)
const batchLaunching = ref(false)

const {
  loadingFiles,
  filesError,
  rootItems,
  activeRoot,
  activeRootName,
  activeRootPath,
  displayNodes,
  selectedNodeKey,
  activeTreeKey,
  expandedNodeKeys,
  rootAccessMessage,
  isRootUnavailable,
  coverageLegend,
  toggleDirectory,
  collapseAllDirectories,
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
  coverage: { loadCoverageIndex, applyCoverageToNodes, getCoverageLegend },
  resetBeforeRootChange: () => {
    resetSearch()
    clearFileSelection()
    selectedNode.value = null
    selectedFile.value = null
    resetSeriesMemory()
    resetMediaState()
    rightTab.value = 'tracks'
  },
  resetBeforeRefresh: () => {
    clearFileSelection()
  }
})

onBeforeUnmount(() => {
  resetSeriesProfile()
})

const canMutateSelected = computed(() => !!selectedNode.value?.path)
const canDeleteSelection = computed(() => (
  (batchMode.value && selectedFileCount.value > 0)
  || Boolean(selectedNode.value && canMutateSelected.value)
))


const toastText = {
  success: '成功',
  error: '失败',
}

const {
  tracks,
  audioTracks,
  pendingTracks,
  tracksLoadError,
  subtitlePreview,
  pendingSubtitle,
  subtitleContentError,
  totalSubtitleEntries,
  selectedTrackIndex,
  selectedAudioTrackIndex,
  useAsr,
  isSubtitleFile,
  supportedTracks,
  hasSupportedSubtitle,
  bitmapTracks,
  asrHint,
  trackOptions,
  audioTrackOptions,
  resetMediaState,
  loadSubtitlePreview,
  loadTracks
} = useFileBrowserMedia({
  activeRootId,
  selectedFile,
  appConfig,
  isBitmapCodec,
  toast,
  toastText
})

const {
  launching,
  options,
  styleOptions,
  outputModeItems,
  subtitleFormatItems,
  bilingualLayoutItems,
  updateSubtitleStyle,
  currentStyle,
  canStartTask,
  startDisabledReason,
  workflowPopoverOpen,
  fileSearchInput,
  focusFileSearch,
  startTask
} = useFileBrowserTaskLaunch({
  appConfig,
  activeRootId,
  selectedFile,
  isSubtitleFile,
  tracks,
  selectedTrackIndex,
  selectedAudioTrackIndex,
  useAsr,
  pendingTracks,
  batchMode,
  selectedFileCount,
  rightTab,
  toast,
  navigateTo: path => navigateTo(path),
  onQueued: () => {
    selectedFile.value = null
    tracks.value = []
    subtitlePreview.value = []
  }
})

const subtitlePreviewSource = computed(() => {
  const file = selectedFile.value
  if (!file || file.isDir || isSubtitleFile.value || !file.path) return undefined
  return { filePath: file.path, rootId: file.rootId || activeRootId.value }
})

const {
  seriesProfile,
  seriesInferredTitle,
  seriesProfileLoading,
  seriesMemoryOpen,
  seriesSaving,
  seriesForm,
  seriesGlossaryRows,
  seriesAutofillSuppressed,
  metadataSearchOpen,
  metadataSearchQuery,
  metadataSearching,
  metadataClearing,
  showSeriesMemory,
  resetSeriesProfile,
  resetSeriesMemory,
  loadSeriesMemory,
  openMetadataSearch,
  searchMetadata,
  clearMetadataFields,
  openSeriesMemoryDialog,
  addSeriesGlossaryRow,
  removeSeriesGlossaryRow,
  saveSeriesMemory
} = useFileBrowserSeriesMemory({
  activeRootId,
  selectedFile,
  isSubtitleFile,
  batchMode,
  options,
  toast,
  toastText
})

let selectionSeq = 0

async function onSelect(node: FileNode) {
  const seq = ++selectionSeq
  selectedNode.value = node
  if (node.isDir) {
    selectedFile.value = null
    tracks.value = []
    audioTracks.value = []
    useAsr.value = false
    rightTab.value = 'tracks'
    subtitlePreview.value = []
    subtitleContentError.value = ''
    tracksLoadError.value = ''
    resetSeriesMemory()
    return
  }

  const ext = node.name.toLowerCase()
  const videoExts = ['.mkv', '.mp4', '.avi', '.webm', '.ts']
  const subExts = ['.srt', '.vtt', '.ass', '.ssa']
  if (!videoExts.some(e => ext.endsWith(e)) && !subExts.some(e => ext.endsWith(e))) {
    toast.add({ title: '格式不支持', description: '视频支持 mkv/mp4/avi/webm/ts，字幕支持 srt/vtt/ass/ssa。', color: 'warning' })
    return
  }

  selectedFile.value = node
  tracks.value = []
  audioTracks.value = []
  useAsr.value = false
  selectedAudioTrackIndex.value = null
  rightTab.value = 'tracks'
  subtitlePreview.value = []
  subtitleContentError.value = ''
  tracksLoadError.value = ''
  if (!batchMode.value && isMobileLayout()) {
    if (activeMobileTab.value === 'files' && typeof window !== 'undefined') savedFilesScrollY = Number(window.scrollY || 0)
    activeMobileTab.value = 'settings'
    rightTab.value = 'tracks'
    void nextTick(scrollBrowserToTop)
  }

  if (isSubtitleFile.value) {
    resetSeriesMemory()
    await loadSubtitlePreview(node, () => seq === selectionSeq)
    return
  }

  if (!batchMode.value) {
    seriesAutofillSuppressed.value = false
    void loadSeriesMemory(node)
  } else {
    resetSeriesMemory()
  }

  await loadTracks(node, () => seq === selectionSeq)
}

function retrySelectedLoad() {
  if (!selectedFile.value) return
  void onSelect(selectedFile.value)
}

function fileSelectionKey(node: FileNode) {
  return sharedFileSelectionKey(node, activeRootId.value)
}

function updateFolderTotalsFromScan(node: FileNode, files: any[]) {
  const counts = computeFolderTotalsFromScan(node, files, activeRootId.value)
  folderVideoTotals.value = { ...folderVideoTotals.value, ...counts }
}

async function toggleFolderSelection(node: FileNode) {
  const rootId = node.rootId || activeRootId.value || 'default'
  const key = buildNodeKey(node.path, rootId)
  const prefix = `${key}/`
  const total = folderSelectionTotal(node, folderVideoTotals.value, activeRootId.value)
  const selected = Array.from(selectedFileKeys.value).filter(fileKey => fileKey.startsWith(prefix) && isVideoSelectionKey(fileKey)).length

  if (total !== null && total > 0 && selected >= total) {
    for (const fileKey of Array.from(selectedFileKeys.value)) {
      if (!fileKey.startsWith(prefix)) continue
      selectedFileKeys.value.delete(fileKey)
      selectedFileMeta.value.delete(fileKey)
    }
    return
  }

  if (folderScanningKeys.value.has(key)) return
  const generation = selectionGeneration.value
  folderScanningKeys.value.add(key)
  try {
    const res = await $fetch<any>('/api/files/scan', { query: { rootId, path: node.path } })
    if (generation !== selectionGeneration.value) return
    const scannedFiles = Array.isArray(res.files) ? res.files : []
    for (const file of scannedFiles) {
      const fileKey = buildNodeKey(file.path, file.rootId || rootId)
      selectedFileKeys.value.add(fileKey)
      selectedFileMeta.value.set(fileKey, file)
    }
    updateFolderTotalsFromScan(node, scannedFiles)
    if (res.truncated) {
      toast.add({ title: '目录内容较多', description: '已达到单次扫描上限，仅加入前 5000 个视频文件。', color: 'warning' })
    }
  } catch (e: any) {
    toast.add({ title: '目录扫描失败', description: e?.data?.message || e?.message || '无法读取目录内容', color: 'error' })
  } finally {
    folderScanningKeys.value.delete(key)
  }
}

async function toggleFileSelection(node: FileNode) {
  if (!node) return
  if (node.isDir) {
    await toggleFolderSelection(node)
    return
  }
  const key = fileSelectionKey(node)
  if (selectedFileKeys.value.has(key)) {
    selectedFileKeys.value.delete(key)
    selectedFileMeta.value.delete(key)
    const nextOverrides = { ...fileOverrides.value }
    delete nextOverrides[key]
    fileOverrides.value = nextOverrides
    const nextCache = { ...trackProbeCache.value }
    delete nextCache[key]
    trackProbeCache.value = nextCache
    if (overrideEditKey.value === key) closeFileOverride()
  } else {
    selectedFileKeys.value.add(key)
    selectedFileMeta.value.set(key, node)
  }
}

function clearFileSelection() {
  selectionGeneration.value += 1
  selectedFileKeys.value.clear()
  selectedFileMeta.value.clear()
  folderVideoTotals.value = {}
  folderScanningKeys.value.clear()
  resetFileOverrides()
}

const {
  fileOverrides,
  overrideEditKey,
  overrideTracks,
  overrideAudioTracks,
  overrideTracksLoading,
  overrideTracksError,
  trackProbeCache,
  overrideSourceOptions,
  currentOverrideFile,
  updateFileOverride,
  resetFileOverrides,
  closeFileOverride,
  overrideTrackOptions,
  overrideAudioTrackOptions,
  overrideSourceType,
  overrideTrackIndex,
  overrideSubtitleLanguage,
  overrideAudioLanguage,
  overrideTargetLanguage,
  overrideOutputMode,
  overrideSubtitleFormat,
  overrideBilingualLayout,
  overrideStylePreset,
  overrideSubtitleStyle,
  updateOverrideSubtitleStyle,
  overrideSummary,
  groupHasOverride,
  applyOverrideToGroup,
  applyGroupOverride,
  applyCurrentOverrideToGroup
} = useFileBrowserBatchOverrides({
  selectedFileMeta,
  fileSelectionKey,
  groupKeyForFile: file => groupKeyForFile(file),
  collectSelectedFiles: () => collectSelectedFiles(selectedFileKeys.value, selectedFileMeta.value),
  options,
  appConfig,
  isBitmapCodec
})

const {
  folderDialogOpen,
  folderDialogMode,
  folderDialogValue,
  folderDialogLoading,
  deleteDialogOpen,
  deleteDialogLoading,
  deleteMode,
  deleteLabel,
  deleteTargetLabel,
  bulkDeletePreview,
  createFolder,
  renameNode,
  deleteNode,
  closeFolderDialog,
  submitFolderDialog,
  confirmDeleteNode
} = useFileBrowserFileOperations({
  activeRootId,
  selectedNode,
  selectedFileKeys,
  selectedFileMeta,
  selectedFileCount,
  batchMode,
  fileOverrides,
  trackProbeCache,
  fileSelectionKey,
  loadRootNodes,
  resetSelectedAfterRemoval: () => {
    selectedNode.value = null
    selectedFile.value = null
    resetSeriesMemory()
    tracks.value = []
    subtitlePreview.value = []
  },
  toast,
  toastText
})

function isSubtitleFileNode(node: FileNode | null | undefined) {
  return /\.(srt|ass|ssa|vtt)$/i.test(String(node?.name || ''))
}

function isSubtitleSelection(node: FileNode) {
  return isSubtitleFileNode(node)
}

function groupKeyForFile(node: FileNode) {
  return sharedGroupKeyForFile(node, activeRootId.value)
}

function groupLabelForFile(node: FileNode) {
  return sharedGroupLabelForFile(node, activeRootName.value)
}

const groupedSelectedFiles = computed(() => groupSelectedFiles(collectSelectedFiles(selectedFileKeys.value, selectedFileMeta.value), {
  fallbackRootId: activeRootId.value,
  rootLabel: activeRootName.value
}))

const batchHelpers = {
  fileSelectionKey,
  isSubtitleSelection,
  groupHasOverride,
  applyGroupOverride,
  openFileOverride,
  overrideSummary
}

async function openFileOverride(key: string) {
  overrideEditKey.value = key
  const cached = trackProbeCache.value[key]
  if (cached) {
    overrideTracks.value = cached.tracks
    overrideAudioTracks.value = cached.audioTracks
    overrideTracksError.value = ''
    return
  }
  const meta = selectedFileMeta.value.get(key)
  if (!meta) return
  overrideTracks.value = []
  overrideAudioTracks.value = []
  if (isSubtitleFileNode(meta)) {
    overrideTracksError.value = ''
    return
  }
  overrideTracksLoading.value = true
  overrideTracksError.value = ''
  try {
    const res = await $fetch<any>('/api/tracks', { query: { path: meta.path, rootId: meta.rootId || activeRootId.value } })
    if (overrideEditKey.value !== key) return
    const tracks = Array.isArray(res.tracks) ? res.tracks : []
    const audioTracks = Array.isArray(res.audioTracks) ? res.audioTracks : []
    trackProbeCache.value = { ...trackProbeCache.value, [key]: { tracks, audioTracks } }
    overrideTracks.value = tracks
    overrideAudioTracks.value = audioTracks
  } catch (e: any) {
    if (overrideEditKey.value === key) {
      overrideTracksError.value = e?.data?.message || e?.message || '无法分析视频轨道'
    }
  } finally {
    if (overrideEditKey.value === key) overrideTracksLoading.value = false
  }
}

async function startBatchTasks() {
  const selected = collectSelectedFiles(selectedFileKeys.value, selectedFileMeta.value)
  if (!selected.length) return
  batchLaunching.value = true
  try {
    const res = await $fetch<any>('/api/task', {
      method: 'POST',
      body: buildBatchTaskPayload({
        files: selected,
        overrides: fileOverrides.value,
        fallbackRootId: activeRootId.value,
        batchPolicy,
        options: options.value
      })
    })
    const skipped = Number(res.skippedDuplicates || 0)
    const reused = Number(res.reusedActive || 0)
    const scheduled = batchPolicy.scheduledAt ? `，计划执行 ${formatDateTime(new Date(batchPolicy.scheduledAt))}` : ''
    const description = `共创建 ${res.taskIds?.length || selected.length} 个任务${scheduled}${skipped ? `，跳过 ${skipped} 个同集重复版本` : ''}${reused ? `，复用 ${reused} 个运行中任务` : ''}`
    toast.add({ title: res.batchId ? '批次已创建' : '已加入队列', description, color: 'success' })
    clearFileSelection()
    navigateTo('/history')
  } catch (e: any) {
    toast.add({ title: '批量创建失败', description: e?.data?.message || e?.message || '无法创建批量任务', color: 'error' })
  } finally {
    batchLaunching.value = false
  }
}

function toggleBatchMode() {
  batchMode.value = !batchMode.value
  if (!batchMode.value) {
    clearFileSelection()
    if (selectedFile.value && !isSubtitleFile.value) void loadSeriesMemory(selectedFile.value)
  } else {
    resetSeriesMemory()
  }
}

defineExpose({
  startBatchTasks,
  fileOverrides,
  selectedFileKeys,
  selectedFileMeta,
  trackProbeCache,
  options,
  batchPolicy,
  fileSelectionKey,
  groupKeyForFile,
  updateFileOverride,
  toggleFileSelection,
  openFileOverride,
  applyOverrideToGroup,
  batchMode,
  selectedNode,
  deleteMode,
  deleteDialogOpen,
  deleteNode,
  confirmDeleteNode
})
</script>
