<template>
  <div ref="layoutRef" class="relative flex min-h-[420px] flex-col gap-3 rounded-lg border border-gray-200/80 bg-white p-3 shadow-sm dark:border-gray-800 dark:bg-gray-950/60 sm:min-h-[560px] sm:p-4 lg:min-h-0 lg:flex-row lg:gap-3.5 lg:overflow-hidden">
    <div v-if="resizeMode" class="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full bg-gray-900/85 px-2.5 py-1 text-xs font-medium text-white shadow-lg">
      {{ resizeHint }}
    </div>

    <div v-if="showSettingsPane" class="flex rounded-lg border border-gray-200/80 bg-gray-50 p-1 dark:border-gray-800 dark:bg-gray-900/60 lg:hidden">
      <button
        type="button"
        class="flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors"
        :class="activeMobileTab === 'files' ? 'bg-white text-primary-700 shadow-sm dark:bg-gray-950 dark:text-primary-400' : 'text-gray-500 dark:text-gray-400'"
        @click="switchMobileTab('files')"
      >
        文件
      </button>
      <button
        type="button"
        class="flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors"
        :class="activeMobileTab === 'settings' ? 'bg-white text-primary-700 shadow-sm dark:bg-gray-950 dark:text-primary-400' : 'text-gray-500 dark:text-gray-400'"
        @click="switchMobileTab('settings')"
      >
        翻译设置
      </button>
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

      <div v-if="batchMode" class="mb-3 space-y-2 rounded-lg border border-primary-100 bg-primary-50/50 p-3 dark:border-primary-900/40 dark:bg-primary-950/20">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-list-plus" class="h-4 w-4 shrink-0 text-primary-600 dark:text-primary-300" />
          <p class="min-w-0 flex-1 truncate text-xs font-semibold text-primary-800 dark:text-primary-200">批量任务</p>
          <UBadge color="primary" variant="subtle" size="sm">{{ selectedFileCount }} 个文件</UBadge>
        </div>
        <div class="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <UFormField label="名称" class="col-span-2 lg:col-span-1">
            <UInput v-model="batchPolicy.name" placeholder="可选" class="w-full" aria-label="批次名称" />
          </UFormField>
          <UFormField label="优先级">
            <UInputNumber v-model="batchPolicy.priority" :min="-1000" :max="1000" class="w-full" aria-label="批次优先级" />
          </UFormField>
          <UFormField label="计划时间">
            <UInput v-model="batchPolicy.scheduledAt" type="datetime-local" class="w-full" aria-label="计划执行时间" />
          </UFormField>
          <UFormField label="失败重试">
            <USelect v-model="batchPolicy.retryPreset" :items="batchRetryPresetOptions" class="w-full" aria-label="失败重试策略" />
          </UFormField>
        </div>
        <details class="rounded-lg bg-white/60 px-2.5 py-1.5 dark:bg-gray-950/30">
          <summary class="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
            <UIcon name="i-lucide-sliders-horizontal" class="h-3.5 w-3.5" />
            轨道与去重
          </summary>
          <div class="mt-2 space-y-2 border-t border-gray-100 pt-2 dark:border-gray-800">
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <UFormField label="字幕语言">
                <USelect v-model="batchPolicy.subtitleLanguage" :items="trackLanguageOptions" class="w-full" />
              </UFormField>
              <UFormField label="音轨语言">
                <USelect v-model="batchPolicy.audioLanguage" :items="trackLanguageOptions" class="w-full" />
              </UFormField>
            </div>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
                <span>同集去重</span>
                <USwitch v-model="batchPolicy.dedupeEpisodes" aria-label="同集多版本自动去重" />
              </label>
              <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
                <span>优先默认轨</span>
                <USwitch v-model="batchPolicy.preferDefault" aria-label="优先默认轨" />
              </label>
              <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
                <span>允许强制轨</span>
                <USwitch v-model="batchPolicy.allowForcedSubtitle" aria-label="允许强制字幕轨" />
              </label>
              <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
                <span>无字幕时 ASR</span>
                <USwitch v-model="batchPolicy.fallbackToAsr" aria-label="无字幕时自动语音识别" />
              </label>
            </div>
          </div>
        </details>
      </div>

      <div class="relative flex-1 min-h-0">
        <div class="absolute top-0 left-0 right-0 h-3 bg-gradient-to-b from-white/70 dark:from-gray-900/65 to-transparent pointer-events-none z-10" />
        <div class="absolute bottom-0 left-0 right-0 h-2 bg-gradient-to-t from-white/40 dark:from-gray-900/45 to-transparent pointer-events-none z-10" />
        <div role="tree" aria-label="文件目录树" class="h-full max-h-[70vh] overflow-y-auto space-y-1 pr-1 custom-scrollbar lg:max-h-none">
          <template v-if="serverSearchActive">
            <FileSearchResults
              :results="serverSearchResults"
              :loading="serverSearchLoading"
              :error="serverSearchError"
              :truncated="serverSearchTruncated"
              :selectable="batchMode"
              :selected-keys="selectedFileKeys"
              :coverage-target-language="String(appConfig?.targetLanguage || 'zh-CN')"
              @select="onSelect"
              @toggle-select="toggleFileSelection"
            />
          </template>
          <template v-else>
          <template v-for="node in displayNodes" :key="`${node.rootId || 'group'}:${node.path || node.name}`">
            <FileNodeItem :node="node" :selected-path="selectedNodeKey" :active-key="activeTreeKey" :expanded-keys="expandedNodeKeys" :selectable="batchMode" :selected-keys="selectedFileKeys" :folder-totals="folderVideoTotals" :folder-selected-counts="selectedFolderVideoCounts" :scanning-keys="folderScanningKeysArray" :search-active="Boolean(debouncedSearchQuery.trim())" :coverage-target-language="String(appConfig?.targetLanguage || 'zh-CN')" @select="onSelect" @toggle-dir="toggleDirectory" @toggle-select="toggleFileSelection" />
          </template>
          <div v-if="!loadingFiles && (!displayNodes || !displayNodes.length)" class="h-full min-h-[180px] flex items-center justify-center text-center px-3">
            <div v-if="isRootUnavailable" class="space-y-3">
              <p class="text-sm font-medium app-text-warning">当前媒体库暂不可访问</p>
              <p class="text-xs text-neutral-400 max-w-xs">{{ rootAccessMessage }}</p>

              <div class="flex items-center justify-center gap-2 flex-wrap">
                <UButton label="管理媒体库" size="xs" color="primary" variant="soft" icon="i-lucide-library-big" to="/media-libraries" />
                <UButton label="刷新列表" size="xs" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="loadingFiles" @click="refreshFiles" />
              </div>
            </div>
            <div v-else class="space-y-3">
              <p class="text-sm font-medium text-gray-600 dark:text-gray-300">当前媒体库暂无内容</p>
              <div class="flex items-center justify-center gap-2 flex-wrap">
                <UButton label="刷新列表" size="xs" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="loadingFiles" @click="refreshFiles" />
                <UButton label="管理媒体库" size="xs" color="primary" variant="soft" icon="i-lucide-library-big" to="/media-libraries" />
              </div>
            </div>
          </div>
          </template>
        </div>
      </div>
    </div>

    <div
      v-if="showSettingsPane"
      class="hidden w-2 cursor-col-resize rounded-full bg-gray-200/80 transition-colors hover:bg-primary-300 focus-ring dark:bg-gray-700/80 dark:hover:bg-primary-700 lg:block"
      :class="{ 'bg-primary-400 dark:bg-primary-600': resizeMode === 'main' }"
      title="拖动调整左右分区宽度；聚焦后按左右方向键微调"
      aria-label="调整左右分栏宽度"
      role="separator"
      aria-orientation="vertical"
      :aria-valuemin="34"
      :aria-valuemax="66"
      :aria-valuenow="Math.round(leftPaneWidth)"
      tabindex="0"
      @mousedown.prevent="resizeMode = 'main'"
      @keydown="handleSplitterKeydown"
    />

    <div v-if="showSettingsPane" class="app-card flex min-w-0 flex-1 flex-col overflow-hidden stagger-fade-in" :class="activeMobileTab === 'settings' ? 'flex' : 'hidden lg:flex'" style="animation-delay: 70ms;">
      <div class="flex shrink-0 items-center justify-between gap-2 border-b border-gray-100/90 px-3 py-2 dark:border-gray-800/70">
        <p class="app-section-title">当前文件与设置</p>
        <UButton label="恢复默认宽度" size="xs" variant="ghost" color="neutral" icon="i-lucide-rotate-ccw" @click="resetLayout" />
      </div>

      <div v-if="batchMode" class="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
        <div class="space-y-3 p-3">
          <div class="app-stat flex items-start gap-2.5">
            <UIcon name="i-lucide-list-plus" class="mt-0.5 h-5 w-5 shrink-0 text-primary-600 dark:text-primary-300" />
            <div class="min-w-0 flex-1">
              <h3 class="app-section-title">批量默认设置</h3>
              <p class="app-meta">已选 {{ selectedFileCount }} 个；未单独覆盖的文件继承此处设置。</p>
            </div>
            <UButton v-if="selectedFileCount" label="清空" icon="i-lucide-x" color="neutral" variant="ghost" size="xs" @click="clearFileSelection" />
          </div>

          <div class="app-card-muted p-3">
            <div class="mb-2 flex items-center justify-between gap-2">
              <p class="text-xs font-semibold text-gray-700 dark:text-gray-200">已选文件</p>
            </div>
            <div v-if="!groupedSelectedFiles.length" class="flex min-h-[120px] items-center justify-center text-center text-xs text-gray-500 dark:text-gray-400">
              尚未选择文件
            </div>
            <div v-else class="space-y-3">
              <div v-for="group in groupedSelectedFiles" :key="group.key" class="rounded-lg border border-gray-200/80 bg-white/70 p-2 dark:border-gray-800 dark:bg-gray-950/30">
                <div class="mb-1 flex flex-wrap items-center gap-2">
                  <UIcon name="i-lucide-folder-tree" class="h-3.5 w-3.5 shrink-0 text-gray-400" />
                  <p class="min-w-0 flex-1 truncate text-xs font-semibold text-gray-700 dark:text-gray-200" :title="group.label">{{ group.label }}</p>
                  <UBadge color="neutral" variant="subtle" size="sm">{{ group.files.length }} 个</UBadge>
                  <UButton v-if="groupHasOverride(group)" label="应用到同组" icon="i-lucide-copy-check" color="primary" variant="soft" size="xs" @click="applyGroupOverride(group)" />
                </div>
                <div class="space-y-1">
                  <button
                    v-for="file in group.files"
                    :key="fileSelectionKey(file)"
                    type="button"
                    class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-primary-50 dark:hover:bg-primary-950/30"
                    :class="overrideEditKey === fileSelectionKey(file) ? 'bg-primary-50 ring-1 ring-primary-200 dark:bg-primary-950/30 dark:ring-primary-900' : ''"
                    @click="openFileOverride(fileSelectionKey(file))"
                  >
                    <UIcon :name="isSubtitleSelection(file) ? 'i-lucide-file-text' : 'i-lucide-video'" class="h-3.5 w-3.5 shrink-0" :class="isSubtitleSelection(file) ? 'app-text-info' : 'text-gray-400'" />
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-xs text-gray-700 dark:text-gray-200">{{ file.name }}</p>
                      <p class="truncate text-[11px] text-gray-400 dark:text-gray-500">{{ file.path }}</p>
                    </div>
                    <UBadge v-if="fileOverrides[fileSelectionKey(file)]" color="primary" variant="subtle" size="sm">{{ overrideSummary(fileOverrides[fileSelectionKey(file)]) }}</UBadge>
                    <UIcon name="i-lucide-sliders-horizontal" class="h-3.5 w-3.5 shrink-0 text-gray-400" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div v-if="overrideEditKey" class="rounded-lg border border-primary-200 bg-primary-50/40 p-3 dark:border-primary-900/50 dark:bg-primary-950/20">
            <div class="mb-2 flex items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="text-xs font-semibold text-primary-900 dark:text-primary-200">单文件覆盖</p>
                <p class="truncate text-[11px] text-primary-700 dark:text-primary-300" :title="currentOverrideFile?.path">{{ currentOverrideFile?.name || '当前文件' }}</p>
              </div>
              <UButton label="关闭" icon="i-lucide-x" color="neutral" variant="ghost" size="xs" @click="closeFileOverride" />
            </div>
            <div v-if="overrideTracksLoading" class="flex min-h-[100px] items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
              <UIcon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" />
              正在读取轨道...
            </div>
            <div v-else-if="overrideTracksError" class="app-info-banner app-info-error">{{ overrideTracksError }}</div>
            <div v-else class="space-y-3">
              <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <UFormField label="轨道来源">
                  <USelect v-model="overrideSourceType" :items="overrideSourceOptions" class="w-full" />
                </UFormField>
                <UFormField v-if="overrideSourceType === 'embedded' || overrideSourceType === 'ocr'" label="字幕轨道">
                  <USelect v-model="overrideTrackIndex" :items="overrideTrackOptions" class="w-full" />
                </UFormField>
                <UFormField v-else-if="overrideSourceType === 'asr'" label="音频轨道">
                  <USelect v-model="overrideTrackIndex" :items="overrideAudioTrackOptions" class="w-full" />
                </UFormField>
              </div>
              <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <UFormField label="字幕语言优先">
                  <USelect v-model="overrideSubtitleLanguage" :items="trackLanguageOptions" class="w-full" />
                </UFormField>
                <UFormField label="音轨语言优先">
                  <USelect v-model="overrideAudioLanguage" :items="trackLanguageOptions" class="w-full" />
                </UFormField>
              </div>
              <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <UFormField label="目标语言">
                  <USelect v-model="overrideTargetLanguage" :items="LANGUAGE_OPTIONS" class="w-full" />
                </UFormField>
                <UFormField label="输出模式">
                  <USelect v-model="overrideOutputMode" :items="outputModeItems" class="w-full" />
                </UFormField>
                <UFormField label="字幕格式">
                  <USelect v-model="overrideSubtitleFormat" :items="subtitleFormatItems" class="w-full" />
                </UFormField>
                <UFormField label="双语布局">
                  <USelect v-model="overrideBilingualLayout" :items="bilingualLayoutItems" :disabled="overrideOutputMode !== 'bilingual'" class="w-full" />
                </UFormField>
              </div>
              <UFormField label="翻译风格">
                <USelect v-model="overrideStylePreset" :items="styleOptions" class="w-full" :disabled="overrideOutputMode === 'original'" />
              </UFormField>
              <SubtitleStyleEditor
                :model-value="overrideSubtitleStyle"
                :output-mode="overrideOutputMode"
                :subtitle-format="overrideSubtitleFormat"
                :bilingual-layout="overrideBilingualLayout"
                compact
                batch
                :show-preview="false"
                @update:model-value="updateOverrideSubtitleStyle"
              />
              <div class="flex flex-wrap justify-end gap-2">
                <UButton label="仅此文件" icon="i-lucide-file-check" color="neutral" variant="soft" size="xs" @click="closeFileOverride" />
                <UButton label="应用到同组" icon="i-lucide-copy-check" color="primary" variant="soft" size="xs" @click="applyCurrentOverrideToGroup" />
              </div>
            </div>
          </div>

          <div class="app-card-muted p-3">
            <p class="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-200">输出与翻译默认</p>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <UFormField label="目标语言">
                <USelect v-model="options.targetLanguage" :items="LANGUAGE_OPTIONS" class="w-full" :disabled="options.outputMode === 'original'" />
              </UFormField>
              <UFormField label="翻译风格">
                <USelect v-model="options.stylePreset" :items="styleOptions" class="w-full" :disabled="options.outputMode === 'original'" />
              </UFormField>
              <UFormField label="输出模式">
                <USelect v-model="options.outputMode" :items="outputModeItems" class="w-full" />
              </UFormField>
              <UFormField label="字幕格式">
                <USelect v-model="options.subtitleFormat" :items="subtitleFormatItems" class="w-full" />
              </UFormField>
              <UFormField label="双语布局" class="sm:col-span-2">
                <USelect v-model="options.bilingualLayout" :items="bilingualLayoutItems" :disabled="options.outputMode !== 'bilingual'" class="w-full" />
              </UFormField>
            </div>
          </div>

          <SubtitleStyleEditor
            :model-value="options.subtitleStyle"
            :output-mode="options.outputMode"
            :subtitle-format="options.subtitleFormat"
            :bilingual-layout="options.bilingualLayout"
            compact
            batch
            :show-preview="false"
            @update:model-value="updateSubtitleStyle"
          />
        </div>
      </div>

      <div v-else-if="selectedFile" class="flex min-h-0 flex-1 flex-col overflow-hidden">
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

          <div class="flex rounded-lg border border-gray-200/80 bg-gray-50 p-1 dark:border-gray-800 dark:bg-gray-900/60">
            <button
              type="button"
              class="flex-1 rounded-md px-2 py-2 text-xs font-medium transition-colors"
              :class="rightTab === 'tracks' ? 'bg-white text-primary-700 shadow-sm dark:bg-gray-950 dark:text-primary-400' : 'text-gray-500 dark:text-gray-400'"
              @click="rightTab = 'tracks'"
            >
              字幕与轨道
            </button>
            <button
              type="button"
              class="flex-1 rounded-md px-2 py-2 text-xs font-medium transition-colors"
              :class="rightTab === 'settings' ? 'bg-white text-primary-700 shadow-sm dark:bg-gray-950 dark:text-primary-400' : 'text-gray-500 dark:text-gray-400'"
              @click="rightTab = 'settings'"
            >
              翻译设置
            </button>
            <button
              type="button"
              class="flex-1 rounded-md px-2 py-2 text-xs font-medium transition-colors"
              :class="rightTab === 'output' ? 'bg-white text-primary-700 shadow-sm dark:bg-gray-950 dark:text-primary-400' : 'text-gray-500 dark:text-gray-400'"
              @click="rightTab = 'output'"
            >
              字幕输出
            </button>
          </div>
          <div v-if="rightTab === 'tracks'" class="app-card-muted p-3">
            <div v-if="isSubtitleFile" class="space-y-2">
              <div v-if="pendingSubtitle" class="flex min-h-[140px] flex-col items-center justify-center">
                <UIcon name="i-lucide-loader-2" class="mb-2 h-6 w-6 animate-spin app-text-info" />
                <p class="app-caption">正在读取字幕内容...</p>
              </div>
              <div v-else-if="subtitleContentError" class="app-info-banner app-info-error flex-col items-stretch gap-2" role="alert">
                <div class="min-w-0">
                  <p class="font-medium">字幕内容加载失败</p>
                  <p class="mt-0.5 break-all opacity-80">{{ subtitleContentError }}</p>
                </div>
                <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="pendingSubtitle" @click="retrySelectedLoad" />
              </div>
              <div v-else-if="subtitlePreview.length" class="relative">
                <div class="pointer-events-none absolute inset-x-0 top-0 z-10 h-3 bg-gradient-to-b from-gray-50/75 to-transparent dark:from-gray-900/70" />
                <div class="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-2 bg-gradient-to-t from-gray-50/45 to-transparent dark:from-gray-900/45" />
                <div class="max-h-[calc(100dvh-24rem)] space-y-2 overflow-y-auto pr-1 custom-scrollbar">
                  <div v-for="entry in subtitlePreview" :key="entry.id" class="rounded-lg border border-gray-100 bg-white p-2.5 shadow-sm dark:border-gray-700/50 dark:bg-gray-800">
                    <div class="mb-1 flex items-center justify-between">
                      <span class="rounded bg-[var(--app-info-soft)] px-1.5 py-0.5 font-mono text-xs leading-none text-[var(--ui-info)]">{{ entry.startTime }}</span>
                      <span class="text-xs text-neutral-400">#{{ entry.id }}</span>
                    </div>
                    <p class="whitespace-pre-wrap text-xs leading-relaxed text-gray-700 dark:text-gray-200">{{ entry.text }}</p>
                  </div>
                  <div v-if="totalSubtitleEntries > subtitlePreview.length" class="py-2 text-center text-xs text-gray-500 dark:text-gray-400">仅预览前 {{ subtitlePreview.length }} 条，共 {{ totalSubtitleEntries }} 条</div>
                </div>
              </div>
              <div v-else class="flex min-h-[140px] flex-col items-center justify-center text-xs text-neutral-400">字幕预览为空</div>
            </div>

            <div v-else-if="pendingTracks" class="flex min-h-[160px] flex-col items-center justify-center">
              <UIcon name="i-lucide-loader-2" class="mb-2 h-6 w-6 animate-spin app-text-info" />
              <p class="app-caption">正在分析视频轨道...</p>
            </div>

            <div v-else-if="tracksLoadError" class="app-info-banner app-info-error flex-col items-stretch gap-2" role="alert">
              <div class="min-w-0">
                <p class="font-medium">字幕轨道加载失败</p>
                <p class="mt-0.5 break-all opacity-80">{{ tracksLoadError }}</p>
              </div>
              <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="pendingTracks" @click="retrySelectedLoad" />
            </div>

            <div v-else-if="tracks.length" class="space-y-2">
              <div class="app-caption flex items-center justify-between">
                <span>可处理轨道 {{ tracks.filter((t: any) => t.isSupported || (appConfig?.ocrEnabled && isBitmapCodec(t.codec))).length }} / {{ tracks.length }}</span>
                <span v-if="selectedTrackIndex !== null && !useAsr">当前选择 #{{ selectedTrackIndex }}</span>
                <span v-else-if="useAsr" class="text-primary-600 dark:text-primary-400">已切换为语音识别</span>
              </div>
              <div
                class="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3"
                role="radiogroup"
                aria-label="字幕轨道"
                :aria-disabled="useAsr"
              >
                <button
                  v-for="track in trackOptions"
                  :key="track.value"
                  type="button"
                  role="radio"
                  :aria-checked="!useAsr && selectedTrackIndex === track.value"
                  :disabled="useAsr || track.disabled"
                  :title="track.tooltip"
                  class="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2.5 py-1.5 text-left text-[13px] leading-5 transition-colors focus-ring disabled:cursor-not-allowed disabled:opacity-70"
                  :class="!useAsr && selectedTrackIndex === track.value
                    ? 'border-primary-400 bg-primary-50 text-primary-900 shadow-sm dark:border-primary-600 dark:bg-primary-950/30 dark:text-primary-100'
                    : 'border-gray-200/80 bg-white/80 text-gray-700 hover:border-primary-200 hover:bg-primary-50/40 dark:border-gray-800 dark:bg-gray-950/40 dark:text-gray-200 dark:hover:border-primary-900 dark:hover:bg-primary-950/20'"
                  @click="selectedTrackIndex = track.value"
                >
                  <span class="shrink-0 font-mono text-[13px] font-semibold text-primary-700 dark:text-primary-300">#{{ track.index }}</span>
                  <span class="min-w-0 flex-1 truncate font-medium" :title="track.language">{{ track.language }}</span>
                  <span class="shrink-0 font-mono text-[11px] text-gray-500 dark:text-gray-400" :title="track.codec">{{ shortCodec(track.codec) }}</span>
                  <span v-if="track.isDefault" class="shrink-0 text-[11px] font-medium text-info-600 dark:text-info-400" title="默认">默认</span>
                  <span v-if="track.isForced" class="shrink-0 text-[11px] font-medium text-warning-600 dark:text-warning-400" title="强制">强制</span>
                  <span v-if="track.ocrAvailable" class="shrink-0 text-[11px] font-medium text-primary-600 dark:text-primary-400" title="OCR 可用">OCR</span>
                  <span v-if="track.unsupportedLabel" class="shrink-0 text-[11px] font-medium text-error-600 dark:text-error-400" :title="track.unsupportedLabel">⚠<span class="sr-only">{{ track.unsupportedLabel }}</span></span>
                </button>
              </div>
            </div>

            <div v-else class="flex min-h-[140px] flex-col items-center justify-center text-center text-xs text-neutral-400">
              <template v-if="useAsr">已启用语音识别，将从所选音频轨道生成字幕</template>
              <template v-else>{{ audioTracks.length ? '未发现文本字幕，可使用语音识别' : '未发现可处理的文本字幕或音频轨道' }}</template>
            </div>

            <div v-if="!isSubtitleFile && bitmapTracks.length && !appConfig?.ocrEnabled && !hasSupportedSubtitle" class="app-info-banner app-info-warning mt-3 flex-col items-stretch gap-1">
              <p class="text-xs font-semibold">发现图像字幕</p>
              <p class="text-xs">PGS / VobSub / DVD 需要先在「设置 → 图像字幕 OCR」启用 OCR；单镜像已内置 OCR 服务。</p>
            </div>

            <div v-if="!isSubtitleFile && audioTracks.length" class="mt-3 rounded-lg border border-primary-100 bg-primary-50/60 p-3 dark:border-primary-900/40 dark:bg-primary-500/5">
              <div class="mb-2 flex items-center justify-between gap-2">
                <div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <p class="text-xs font-semibold text-primary-800 dark:text-primary-200">语音识别</p>
                    <UBadge v-if="useAsr" color="primary" variant="subtle" size="sm">已启用</UBadge>
                    <UBadge v-else-if="hasSupportedSubtitle" color="neutral" variant="subtle" size="sm">可选</UBadge>
                  </div>
                  <p class="text-xs text-primary-800 dark:text-primary-200">{{ asrHint }}</p>
                  <p v-if="!appConfig?.asrEnabled" class="mt-1 text-xs app-text-warning">请先在设置中启用语音识别。</p>
                  <p v-else-if="!useAsr && !hasSupportedSubtitle && !bitmapTracks.length" class="mt-1 text-xs app-text-warning">当前视频没有可用的文本/图像字幕轨；关闭语音识别后无法创建任务。</p>
                </div>
                <USwitch v-model="useAsr" :disabled="!audioTracks.length || !appConfig?.asrEnabled" aria-label="使用语音识别" />
              </div>
              <div
                v-if="useAsr"
                class="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3"
                role="radiogroup"
                aria-label="音频轨道"
              >
                <button
                  v-for="track in audioTrackOptions"
                  :key="track.value"
                  type="button"
                  role="radio"
                  :aria-checked="selectedAudioTrackIndex === track.value"
                  :title="track.tooltip"
                  class="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2.5 py-1.5 text-left text-[13px] leading-5 transition-colors focus-ring"
                  :class="selectedAudioTrackIndex === track.value
                    ? 'border-primary-400 bg-primary-50 text-primary-900 shadow-sm dark:border-primary-600 dark:bg-primary-950/30 dark:text-primary-100'
                    : 'border-gray-200/80 bg-white/80 text-gray-700 hover:border-primary-200 hover:bg-primary-50/40 dark:border-gray-800 dark:bg-gray-950/40 dark:text-gray-200 dark:hover:border-primary-900 dark:hover:bg-primary-950/20'"
                  @click="selectedAudioTrackIndex = track.value"
                >
                  <span class="shrink-0 font-mono text-[13px] font-semibold text-primary-700 dark:text-primary-300">#{{ track.index }}</span>
                  <span class="min-w-0 flex-1 truncate font-medium" :title="track.language">{{ track.language }}</span>
                  <span class="shrink-0 font-mono text-[11px] text-gray-500 dark:text-gray-400" :title="track.codec">{{ shortCodec(track.codec) }}</span>
                  <span v-if="track.isDefault" class="shrink-0 text-[11px] font-medium text-info-600 dark:text-info-400" title="默认">默认</span>
                  <span v-if="track.channels" class="shrink-0 text-[11px] text-gray-500 dark:text-gray-400">{{ track.channels }}ch</span>
                </button>
              </div>
            </div>
          </div>

          <div v-if="rightTab === 'settings'" class="app-card-muted p-3">
            <p v-if="simpleMode" class="mb-2 flex items-center gap-1.5 rounded-lg border border-primary-100 bg-primary-50/60 px-3 py-2 text-xs leading-5 text-primary-700 dark:border-primary-900/40 dark:bg-primary-500/5 dark:text-primary-300">
              <UIcon name="i-lucide-wand-sparkles" class="h-3.5 w-3.5 shrink-0" />
              简洁模式已开启，高级选项已隐藏
            </p>
            <div class="space-y-4">
              <div class="space-y-3 p-0.5">

                <template v-if="!simpleMode">
                  <UFormField label="翻译风格">
                    <USelect v-model="options.stylePreset" :items="styleOptions" class="w-full" :disabled="options.outputMode === 'original'" />
                  </UFormField>
                  <div v-if="currentStyle" class="flex items-start gap-3 rounded-lg border border-gray-100 bg-gray-50 p-3 transition-all dark:border-gray-700/50 dark:bg-gray-800/50">
                    <UIcon :name="currentStyle.icon || 'i-lucide-wand-sparkles'" class="mt-0.5 h-5 w-5 shrink-0 text-primary-700" />
                    <div class="min-w-0 space-y-0.5">
                      <p class="text-xs font-semibold text-gray-800 dark:text-gray-200">{{ currentStyle.name }}</p>
                      <p class="app-caption">{{ currentStyle.description }}</p>
                    </div>
                  </div>
                </template>
                <p v-if="!simpleMode" class="app-meta font-medium">作品背景与追加要求</p>
              </div>

              <div v-if="!simpleMode" class="space-y-3 pt-1" :class="{ 'opacity-70': options.outputMode === 'original' }">
                <div v-if="showSeriesMemory" class="flex flex-wrap items-center gap-2 rounded-lg border border-primary-100 bg-primary-50/60 px-3 py-2 dark:border-primary-900/40 dark:bg-primary-500/5">
                  <UIcon name="i-lucide-brain" class="h-4 w-4 shrink-0 text-primary-600 dark:text-primary-400" />
                  <span class="text-xs font-semibold text-primary-800 dark:text-primary-200">系列记忆</span>
                  <UBadge v-if="seriesProfileLoading" color="neutral" variant="subtle" size="sm">加载中</UBadge>
                  <UBadge v-else-if="seriesProfile && !seriesAutofillSuppressed" color="primary" variant="subtle" size="sm">已应用</UBadge>
                  <UBadge v-else-if="seriesProfile" color="neutral" variant="subtle" size="sm">已忽略</UBadge>
                  <UBadge v-else color="neutral" variant="subtle" size="sm">暂无</UBadge>
                  <span v-if="seriesProfile?.title || seriesInferredTitle" class="min-w-0 flex-1 truncate text-xs text-primary-800 dark:text-primary-200" :title="seriesProfile?.title || seriesInferredTitle">
                    {{ seriesProfile?.title || seriesInferredTitle }}
                  </span>
                  <UButton label="编辑系列记忆" icon="i-lucide-pencil" color="primary" variant="soft" size="xs" class="ml-auto shrink-0" @click="openSeriesMemoryDialog" />
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-xs font-medium text-gray-600 dark:text-gray-300">片名与剧情背景</p>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <UButton label="搜索 TMDB" icon="i-lucide-search" size="xs" color="primary" variant="soft" :loading="metadataSearching" @click="openMetadataSearch" />
                    <UButton label="清空" icon="i-lucide-eraser" size="xs" color="neutral" variant="ghost" :loading="metadataClearing" @click="clearMetadataFields" />
                  </div>
                </div>
                <div class="grid grid-cols-1 gap-3">
                  <UFormField label="片名 / 剧集名">
                    <UInput v-model="options.contentTitle" placeholder="例如：权力的游戏 S01E01" class="w-full" :disabled="options.outputMode === 'original'" />
                  </UFormField>
                  <UFormField label="剧情背景 / 人物关系">
                    <UTextarea v-model="options.contentBackground" :rows="3" autoresize :maxrows="6" placeholder="例如：本集发生在北境，琼恩与守夜人首次相遇；主要人物有..." class="w-full" :disabled="options.outputMode === 'original'" />
                  </UFormField>
                  <UFormField label="额外翻译要求">
                    <UTextarea v-model="options.customInstructions" :rows="2" autoresize :maxrows="5" placeholder="例如：角色名保持与术语表一致；不要使用网络流行语。" class="w-full" :disabled="options.outputMode === 'original'" />
                  </UFormField>
                </div>

              </div>
            </div>
          </div>

          <div v-if="rightTab === 'output'" class="app-card-muted p-3">
            <div class="space-y-4">
              <div class="space-y-3">
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <UFormField label="目标语言">
                    <USelect v-model="options.targetLanguage" :items="LANGUAGE_OPTIONS" class="w-full" :disabled="options.outputMode === 'original'" />
                  </UFormField>
                  <UFormField label="输出模式">
                    <USelect v-model="options.outputMode" :items="outputModeItems" class="w-full" />
                  </UFormField>
                  <UFormField label="字幕格式">
                    <USelect v-model="options.subtitleFormat" :items="subtitleFormatItems" class="w-full" />
                  </UFormField>
                  <UFormField label="双语布局">
                    <USelect v-model="options.bilingualLayout" :items="bilingualLayoutItems" :disabled="options.outputMode !== 'bilingual'" class="w-full" />
                  </UFormField>
                </div>
                <p v-if="options.outputMode === 'original'" class="text-xs app-text-warning">仅导出原字幕：跳过 AI 翻译，沿用所选字幕轨道。</p>
                <SubtitleStyleEditor
                  v-if="!simpleMode"
                  :model-value="options.subtitleStyle"
                  :output-mode="options.outputMode"
                  :subtitle-format="options.subtitleFormat"
                  :bilingual-layout="options.bilingualLayout"
                  :preview-source="subtitlePreviewSource"
                  @update:model-value="updateSubtitleStyle"
                />
              </div>
            </div>
          </div>
        </div>

        <div class="shrink-0 border-t border-gray-200/85 bg-white/95 px-3 py-3 shadow-sm dark:border-gray-800/80 dark:bg-gray-900/90">
          <div class="flex gap-2.5">
            <UButton :label="launching === 'queue' ? '正在加入队列...' : '加入队列'" color="neutral" variant="soft" size="sm" class="flex-1 justify-center" icon="i-lucide-list-plus" :loading="launching === 'queue'" :disabled="!canStartTask || Boolean(launching)" :title="canStartTask ? undefined : startDisabledReason" @click="startTask(true)" />
            <UButton :label="launching === 'start' ? '正在创建任务...' : (options.outputMode === 'original' ? '导出字幕' : '开始翻译')" color="primary" size="sm" class="flex-1 justify-center" icon="i-lucide-sparkles" :loading="launching === 'start'" :disabled="!canStartTask || Boolean(launching)" :title="canStartTask ? undefined : startDisabledReason" @click="startTask(false)" />
          </div>
          <p v-if="!canStartTask && startDisabledReason" class="app-meta mt-2 text-center">{{ startDisabledReason }}</p>
        </div>
      </div>

      <div v-else class="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-8 text-center">
        <div class="max-w-md space-y-5">
          <div class="mx-auto w-fit rounded-lg bg-primary-50 p-4 dark:bg-primary-500/10">
            <UIcon name="i-lucide-file-video-2" class="h-10 w-10 text-primary-600 dark:text-primary-400" />
          </div>
          <h4 class="text-lg font-semibold text-gray-800 dark:text-gray-100">选择视频或字幕开始</h4>
        </div>
      </div>
    </div>


    <UModal v-model:open="folderDialogOpen" :title="folderDialogMode === 'create' ? '新建文件夹' : '重命名'" :description="folderDialogMode === 'create' ? '请输入新文件夹名称。' : '请输入新的文件名或目录名。'">
      <template #content>
        <div class="p-5 space-y-4">
          <div class="rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/40 p-3 text-xs text-gray-500 dark:text-gray-400 break-all">
            {{ folderDialogMode === 'create' ? `创建位置：${activeRootPath}` : `当前对象：${selectedNode?.name || '-'}` }}
          </div>
          <UFormField :label="folderDialogMode === 'create' ? '文件夹名称' : '新名称'" required>
            <UInput v-model="folderDialogValue" :placeholder="folderDialogMode === 'create' ? '例如：Season 2' : '请输入新的名称'" class="w-full" @keyup.enter="submitFolderDialog" />
          </UFormField>
          <div class="flex items-center justify-end gap-3">
            <UButton label="取消" color="neutral" variant="ghost" @click="closeFolderDialog()" />
            <UButton :label="folderDialogMode === 'create' ? '创建' : '保存'" color="primary" :loading="folderDialogLoading" @click="submitFolderDialog" />
          </div>
        </div>
      </template>
    </UModal>

    <UModal v-model:open="deleteDialogOpen" title="确认删除" description="删除后不可恢复，请确认是否继续。">
      <template #content>
        <div class="p-5 space-y-4">
          <div class="app-info-banner app-info-error items-start gap-3 p-3">
            <UIcon name="i-lucide-alert-triangle" class="w-5 h-5 mt-0.5 shrink-0" />
            <div class="space-y-1 min-w-0">
              <p class="text-sm font-medium">即将删除：{{ deleteTargetLabel }}</p>
              <p v-if="deleteMode === 'bulk'" class="text-xs opacity-90 break-all">{{ bulkDeletePreview }}</p>
              <p class="text-xs opacity-90 break-all">此操作将永久删除所选文件或目录，请谨慎确认。</p>
            </div>
          </div>
          <div class="flex items-center justify-end gap-3">
            <UButton label="取消" color="neutral" variant="ghost" @click="deleteDialogOpen = false" />
            <UButton label="确认删除" color="error" variant="soft" :loading="deleteDialogLoading" @click="confirmDeleteNode" />
          </div>
        </div>
      </template>
    </UModal>
    <UModal v-model:open="seriesMemoryOpen" title="编辑系列记忆" description="为当前系列保存标题、背景、摘要与术语表，后续剧集可自动复用。">
      <template #content>
        <div class="space-y-4 p-5">
          <div class="rounded-lg border border-gray-100 bg-gray-50/70 p-3 text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-900/40 dark:text-gray-400 break-all">
            {{ seriesProfile?.title || seriesInferredTitle || selectedFile?.name || '当前视频' }}
          </div>
          <UFormField label="系列标题">
            <UInput v-model="seriesForm.title" placeholder="例如：权力的游戏" class="w-full" />
          </UFormField>
          <UFormField label="剧情背景 / 人物关系">
            <UTextarea v-model="seriesForm.background" :rows="3" autoresize :maxrows="8" placeholder="例如：故事发生在维斯特洛大陆，主要家族之间争夺铁王座。" class="w-full" />
          </UFormField>
          <UFormField label="系列摘要">
            <UTextarea v-model="seriesForm.summary" :rows="2" autoresize :maxrows="6" placeholder="例如：前几集的关键剧情、人物关系变化或翻译约定。" class="w-full" />
          </UFormField>
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-gray-700 dark:text-gray-300">系列术语表</span>
              <UButton label="添加术语" icon="i-lucide-plus" size="xs" color="primary" variant="soft" @click="addSeriesGlossaryRow" />
            </div>
            <div v-if="seriesGlossaryRows.length" class="space-y-2">
              <div v-for="(row, index) in seriesGlossaryRows" :key="index" class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
                <UInput v-model="row.key" placeholder="原文/人名" />
                <UInput v-model="row.value" placeholder="译文" />
                <UButton icon="i-lucide-trash-2" color="error" variant="ghost" size="sm" aria-label="删除术语" @click="removeSeriesGlossaryRow(index)" />
              </div>
            </div>
            <p v-else class="text-xs text-gray-500 dark:text-gray-400">暂无术语，点击“添加术语”开始配置。</p>
          </div>
          <div class="flex items-center justify-end gap-3">
            <UButton label="取消" color="neutral" variant="ghost" @click="seriesMemoryOpen = false" />
            <UButton label="保存系列记忆" color="primary" :loading="seriesSaving" @click="saveSeriesMemory" />
          </div>
        </div>
      </template>
    </UModal>
    <UModal v-model:open="metadataSearchOpen" title="搜索 TMDB 元数据" description="手动输入关键词搜索；留空则使用当前文件名。结果只会填入当前任务，不会自动搜索。">
      <template #content>
        <div class="space-y-4 p-5">
          <UFormField label="搜索关键词">
            <UInput v-model="metadataSearchQuery" placeholder="例如：片名 或 剧名 S01E01；留空使用文件名" class="w-full" @keydown.enter.prevent="searchMetadata" />
          </UFormField>
          <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">搜索会使用设置页保存的 TMDB API Key。体育赛事等文件可能没有匹配结果，建议直接清空后手动填写。</p>
          <div class="flex items-center justify-end gap-3">
            <UButton label="取消" color="neutral" variant="ghost" @click="metadataSearchOpen = false" />
            <UButton label="搜索并填充" icon="i-lucide-search" color="primary" :loading="metadataSearching" @click="searchMetadata" />
          </div>
        </div>
      </template>
    </UModal>

    <div class="fixed bottom-24 right-3 z-40 lg:bottom-auto lg:right-0 lg:top-1/2 lg:-translate-y-1/2" aria-label="翻译流程" role="region">
      <UPopover v-model:open="workflowPopoverOpen" :content="{ side: 'left', align: 'center', sideOffset: 12 }">
        <AppSideDockButton
          :icon="workflowStepIcon"
          label="流程"
          accessible-label="打开翻译流程"
          :expanded="workflowPopoverOpen"
          :badge="`${workflowStage}/${workflowSteps.length}`"
          :progress="workflowProgressPercent"
        >
          <template #tooltip>
            <span class="block font-semibold text-gray-800 dark:text-gray-100">第 {{ workflowStage }} 步 · {{ currentWorkflowStepLabel }}</span>
            <span class="mt-0.5 block">点击查看完整流程</span>
          </template>
        </AppSideDockButton>

        <template #content>
          <div class="w-72 space-y-3 p-3">
            <div>
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="app-section-title">第 {{ workflowStage }} 步 / {{ workflowSteps.length }}</p>
                  <p class="app-meta mt-0.5">{{ workflowContextText }}</p>
                </div>
                <span class="app-pill app-pill-primary shrink-0">{{ currentWorkflowStepLabel }}</span>
              </div>
            </div>

            <div class="space-y-1">
              <div
                v-for="step in workflowSteps"
                :key="step.id"
                class="flex items-center gap-2 rounded-lg px-2 py-1.5"
                :class="step.state === 'current' ? 'bg-primary-50 dark:bg-primary-950/20' : ''"
                :data-state="step.state"
                :aria-current="step.state === 'current' ? 'step' : undefined"
              >
                <span
                  class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold"
                  :class="step.state === 'done'
                    ? 'border-success-500 bg-success-500 text-white'
                    : step.state === 'current'
                      ? 'border-primary-500 bg-primary-500 text-white'
                      : 'border-gray-300 text-gray-500 dark:border-gray-700 dark:text-gray-400'"
                >
                  <UIcon v-if="step.state === 'done'" name="i-lucide-check" class="h-3 w-3" />
                  <template v-else>{{ step.number }}</template>
                </span>
                <span
                  class="min-w-0 flex-1 text-xs"
                  :class="step.state === 'done'
                    ? 'text-success-700 dark:text-success-400'
                    : step.state === 'current'
                      ? 'font-semibold text-primary-700 dark:text-primary-300'
                      : 'text-gray-500 dark:text-gray-400'"
                >
                  {{ step.label }}
                </span>
              </div>
            </div>

            <div class="border-t border-gray-100 pt-3 dark:border-gray-800">
              <UButton
                v-if="workflowStage === 1"
                label="定位到文件列表"
                icon="i-lucide-search"
                size="xs"
                color="primary"
                variant="soft"
                class="w-full justify-center"
                @click="focusFileSearch"
              />
              <div v-else-if="workflowStage === 2" class="grid grid-cols-3 gap-1.5">
                <UButton label="轨道" size="xs" color="neutral" variant="soft" class="justify-center" @click="selectWorkflowTab('tracks')" />
                <UButton label="翻译" size="xs" color="neutral" variant="soft" class="justify-center" @click="selectWorkflowTab('settings')" />
                <UButton label="输出" size="xs" color="neutral" variant="soft" class="justify-center" @click="selectWorkflowTab('output')" />
              </div>
              <UButton
                v-else
                label="开始翻译"
                icon="i-lucide-play"
                size="xs"
                color="primary"
                variant="solid"
                class="w-full justify-center"
                :disabled="!canStartTask || Boolean(launching)"
                :title="canStartTask ? undefined : startDisabledReason"
                @click="startWorkflowTask"
              />
            </div>
          </div>
        </template>
      </UPopover>
    </div>
  </div>
</template>

<script setup lang="ts">
import { formatDateTime } from '~~/shared/time'
import { defineAsyncComponent, nextTick } from 'vue'
import { STYLE_PRESETS } from '~~/shared/stylePresets'
import { LANGUAGE_OPTIONS } from '~~/shared/languages'
import { BILINGUAL_LAYOUT_OPTIONS, OUTPUT_MODE_OPTIONS, SUBTITLE_FORMAT_OPTIONS } from '~~/shared/taskLabels'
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
import { createSubtitleStyle, normalizeSubtitleStyle, normalizeSubtitleStylePreset } from '~~/shared/subtitleStyles'
import type { FileNode, SubtitleOutputStyle } from '~~/types'
import FileSearchResults from './FileSearchResults.vue'
import { useSeriesProfile, type SeriesProfile } from '../composables/useSeriesProfile'
import { useSimpleMode } from '../composables/useSimpleMode'
import { useFileBrowserCoverage } from '../composables/useFileBrowserCoverage'
import { useFileBrowserSearch } from '../composables/useFileBrowserSearch'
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
const activeMobileTab = ref<'files' | 'settings'>('files')
const rightTab = ref<'tracks' | 'settings' | 'output'>('tracks')

function switchMobileTab(tab: 'files' | 'settings') {
  activeMobileTab.value = tab
  if (tab === 'settings') rightTab.value = 'settings'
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
const layoutRef = ref<HTMLElement | null>(null)
const leftPaneWidth = ref(50)
const resizeMode = ref<'main' | null>(null)
const showSettingsPane = computed(() => true)
const LAYOUT_STORAGE_KEY = 'subx:file-browser-layout'
const TREE_STATE_STORAGE_KEY = 'subx:file-browser-tree-state'
const files = ref<FileNode[]>([])
const loadingFiles = ref(false)
const selectedFileKeys = ref<Set<string>>(new Set())
const selectedFileMeta = ref<Map<string, FileNode>>(new Map())
const selectedFileCount = computed(() => selectedFileKeys.value.size)
const selectedFolderVideoCounts = computed<Record<string, number>>(() => computeSelectedFolderVideoCounts(selectedFileKeys.value))
const folderVideoTotals = ref<Record<string, number>>({})
const folderScanningKeys = ref<Set<string>>(new Set())
const folderScanningKeysArray = computed(() => Array.from(folderScanningKeys.value))
const selectionGeneration = ref(0)
const batchLaunching = ref(false)
const filesError = ref<any>(null)

const rootItems = computed(() => {
  const configured = Array.isArray(appConfig.value?.mediaRoots) ? [...appConfig.value.mediaRoots].filter((root: any) => root.enabled !== false && root.name && root.path).sort((a: any, b: any) => {
    if (a.isDefault === b.isDefault) return (a.order || 0) - (b.order || 0)
    return a.isDefault ? -1 : 1
  }) : []
  if (configured.length) {
    return configured.map((root: any) => ({ label: root.name, value: root.id }))
  }
  return [{ label: '默认媒体库', value: 'default' }]
})

watch(rootItems, async (items) => {
  if (!items.length) return
  const nextRootId = items.find((item: any) => item.value === activeRootId.value)?.value || items[0]!.value
  if (nextRootId !== activeRootId.value) {
    activeRootId.value = nextRootId
  }
  if (!files.value.length && activeRootId.value) {
    await loadRootNodes()
  }
}, { immediate: true })

const activeRoot = computed(() => rootItems.value.find((item: any) => item.value === activeRootId.value))
const activeRootName = computed(() => activeRoot.value?.label || '默认媒体库')
const activeRootPath = computed(() => {
  const configured = Array.isArray(appConfig.value?.mediaRoots) ? appConfig.value.mediaRoots : []
  return configured.find((root: any) => root.id === activeRootId.value)?.path || '/media'
})

function filterNodes(nodes: FileNode[], keyword: string): FileNode[] {
  if (!keyword) return nodes
  const normalized = keyword.trim().toLowerCase()
  if (!normalized) return nodes

  return nodes
    .map((node) => {
      const children = Array.isArray(node.children) ? filterNodes(node.children, normalized) : []
      const haystack = `${node.name || ''} ${node.path || ''}`.toLowerCase()
      const matched = haystack.includes(normalized)
      if (matched || children.length) {
        return {
          ...node,
          children: node.isDir ? children : node.children
        }
      }
      return null
    })
    .filter(Boolean) as FileNode[]
}

onBeforeUnmount(() => {
  resetSeriesProfile()
})

const displayNodes = computed<FileNode[]>(() => filterNodes(files.value || [], debouncedSearchQuery.value))

const selectedNodeKey = computed(() => {
  if (!selectedNode.value) return ''
  return `${selectedNode.value.rootId || 'default'}:${selectedNode.value.path}`
})
const activeTreeKey = computed(() => {
  if (selectedNodeKey.value) return selectedNodeKey.value
  const first = displayNodes.value?.[0]
  return first ? `${first.rootId || activeRootId.value || 'default'}:${first.path || ''}` : ''
})

const expandedTreeState = ref<Record<string, string[]>>({})
const expandedNodeKeys = computed(() => expandedTreeState.value[activeRootId.value || 'default'] || [])

const canMutateSelected = computed(() => !!selectedNode.value?.path)
const canDeleteSelection = computed(() => (
  (batchMode.value && selectedFileCount.value > 0)
  || Boolean(selectedNode.value && canMutateSelected.value)
))


const rootAccessMessage = computed(() => filesError.value?.data?.message || '')
const isRootUnavailable = computed(() => !!filesError.value)

function persistExpandedTreeState() {
  if (!import.meta.client) return
  localStorage.setItem(TREE_STATE_STORAGE_KEY, JSON.stringify(expandedTreeState.value))
}

function setExpandedKeys(rootId: string, keys: string[]) {
  expandedTreeState.value = {
    ...expandedTreeState.value,
    [rootId]: Array.from(new Set(keys))
  }
  persistExpandedTreeState()
}

function ensureExpandedForNode(node: FileNode) {
  const rootId = node.rootId || activeRootId.value || 'default'
  const keys = [...expandedNodeKeys.value, ...getAncestorKeys(node, activeRootId.value)]
  setExpandedKeys(rootId, keys)
}

async function toggleDirectory(node: FileNode) {
  if (!node.isDir) return
  const rootId = node.rootId || activeRootId.value || 'default'
  const key = buildNodeKey(node.path, rootId)
  const current = expandedTreeState.value[rootId] || []
  const isOpen = current.includes(key)

  if (isOpen) {
    setExpandedKeys(rootId, current.filter(item => item !== key))
    return
  }

  setExpandedKeys(rootId, [...current, key])
  await loadDirectoryChildren(node)
}

function collapseAllDirectories() {
  const rootId = activeRootId.value || 'default'
  setExpandedKeys(rootId, [])
}


const coverageLegend = computed(() => getCoverageLegend(String(appConfig.value?.targetLanguage || 'zh-CN')))

async function loadRootNodes() {
  if (!activeRootId.value) return
  loadingFiles.value = true
  filesError.value = null
  try {
    const [, nodes] = await Promise.all([
      loadCoverageIndex(activeRootId.value, String(appConfig.value?.targetLanguage || 'zh-CN'), requestFetch),
      requestFetch('/api/files', { query: { rootId: activeRootId.value } })
    ])
    files.value = applyCoverageToNodes(nodes)
    await restoreExpandedDirectories(activeRootId.value)
  } catch (e: any) {
    filesError.value = e
    files.value = []
  } finally {
    loadingFiles.value = false
  }
}

async function loadDirectoryChildren(node: FileNode) {
  if (!node.isDir || node.loaded) return
  const rootId = node.rootId || activeRootId.value
  try {
    const children = await requestFetch('/api/files', { query: { rootId, path: node.path } })
    const decorated = applyCoverageToNodes(children as FileNode[])
    files.value = updateNodeTree(files.value, node.path, current => ({ ...current, children: decorated, loaded: true, hasChildren: decorated.length > 0 }))
  } catch (e: any) {
    toast.add({ title: toastText.error, description: e?.data?.message || '无法加载目录内容', color: 'error' })
  }
}

async function restoreExpandedDirectories(rootId = activeRootId.value) {
  if (!rootId || !files.value.length) return
  const prefix = rootId + ':'
  const expandedPaths = (expandedTreeState.value[rootId] || [])
    .filter(key => key.startsWith(prefix))
    .map(key => key.slice(prefix.length))
    .filter(Boolean)
    .sort((a, b) => a.split('/').length - b.split('/').length)

  const byDepth = new Map<number, string[]>()
  for (const dirPath of expandedPaths) {
    const depth = dirPath.split('/').length
    const list = byDepth.get(depth) || []
    list.push(dirPath)
    byDepth.set(depth, list)
  }

  for (const depth of Array.from(byDepth.keys()).sort((a, b) => a - b)) {
    const batch = (byDepth.get(depth) || [])
      .map(dirPath => findNodeByPath(files.value, dirPath))
      .filter((node): node is FileNode => Boolean(node?.isDir && !node.loaded && node.hasChildren !== false))
    await Promise.all(batch.map(node => loadDirectoryChildren(node)))
  }
}

async function handleRootChange() {
  resetSearch()
  clearFileSelection()
  selectedNode.value = null
  selectedFile.value = null
  resetSeriesMemory()
  resetMediaState()
  rightTab.value = 'tracks'
  await loadRootNodes()
}

async function refreshFiles() {
  clearFileSelection()
  await loadRootNodes()
  if (filesError.value) {
    toast.add({ title: toastText.error, description: filesError.value.data?.message || '请检查媒体目录挂载和权限', color: 'error' })
    return
  }
  toast.add({ title: toastText.success, description: '文件列表已刷新', color: 'success' })
}

watch(filesError, (err: any) => {
  if (!err) return
  toast.add({ title: toastText.error, description: err.data?.message || '请检查媒体目录挂载和权限', color: 'error' })
})

const launching = ref<'' | 'queue' | 'start'>('')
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

const customStylePresets = computed(() => Array.isArray(appConfig.value?.customStylePresets) ? appConfig.value.customStylePresets : [])
const allStylePresets = computed(() => [...STYLE_PRESETS, ...customStylePresets.value])
const styleOptions = computed(() => allStylePresets.value.map(s => ({ label: s.name, value: s.id })))
const outputModeItems = OUTPUT_MODE_OPTIONS
const subtitleFormatItems = SUBTITLE_FORMAT_OPTIONS
const bilingualLayoutItems = BILINGUAL_LAYOUT_OPTIONS

const options = ref({
  stylePreset: 'default',
  targetLanguage: 'zh-CN',
  outputMode: 'translated' as 'translated' | 'bilingual' | 'original',
  subtitleFormat: 'srt' as 'srt' | 'ass' | 'both',
  subtitleStylePreset: 'mono_clean',
  subtitleStyle: createSubtitleStyle('mono_clean', 'translated') as SubtitleOutputStyle,
  bilingualLayout: 'translated_first' as 'translated_first' | 'original_first',
  contentTitle: '',
  contentBackground: '',
  customInstructions: ''
})

watch(appConfig, (cfg: any) => {
  if (!cfg) return
  const outputMode = cfg.outputMode || options.value.outputMode || 'translated'
  const subtitleStyle = normalizeSubtitleStyle(cfg.subtitleStyle || cfg.subtitleStylePreset || options.value.subtitleStyle, outputMode)
  options.value = {
    stylePreset: cfg.stylePreset || options.value.stylePreset || 'default',
    targetLanguage: cfg.targetLanguage || options.value.targetLanguage || 'zh-CN',
    outputMode,
    subtitleFormat: cfg.subtitleFormat || options.value.subtitleFormat || 'srt',
    subtitleStylePreset: subtitleStyle.presetId,
    subtitleStyle,
    bilingualLayout: cfg.bilingualLayout || options.value.bilingualLayout || 'translated_first',
    contentTitle: options.value.contentTitle,
    contentBackground: options.value.contentBackground,
    customInstructions: options.value.customInstructions
  }
}, { immediate: true, once: true })

watch(() => options.value.outputMode, (mode) => {
  const nextPreset = normalizeSubtitleStylePreset(options.value.subtitleStyle?.presetId || options.value.subtitleStylePreset, mode)
  if (nextPreset === options.value.subtitleStyle?.presetId) return
  options.value.subtitleStyle = createSubtitleStyle(nextPreset, mode)
  options.value.subtitleStylePreset = options.value.subtitleStyle.presetId
})

function updateSubtitleStyle(value: SubtitleOutputStyle) {
  const normalized = normalizeSubtitleStyle(value, options.value.outputMode)
  options.value.subtitleStyle = normalized
  options.value.subtitleStylePreset = normalized.presetId
}

const currentStyle = computed(() => allStylePresets.value.find(s => s.id === options.value.stylePreset))
function isBitmapCodec(codec: string) {
  return ['hdmv_pgs_subtitle', 'pgssub', 'dvd_subtitle', 'dvdsub', 'dvb_subtitle', 'xsub'].includes(String(codec || '').toLowerCase())
}
function shortCodec(codec: string) {
  const value = String(codec || 'unknown').toLowerCase()
  if (value === 'hdmv_pgs_subtitle' || value === 'pgssub') return 'PGS'
  if (value.includes('dvd') || value === 'vobsub') return 'VobSub'
  if (value === 'subrip') return 'subrip'
  if (value === 'webvtt') return 'vtt'
  return value.length > 8 ? `${value.slice(0, 8)}…` : value
}
const canStartTask = computed(() => {
  if (!selectedFile.value) return false
  if (isSubtitleFile.value) return true
  if (useAsr.value) return selectedAudioTrackIndex.value !== null && Boolean(appConfig.value?.asrEnabled)
  const track = tracks.value.find((item: any) => item.index === selectedTrackIndex.value)
  if (!track) return false
  return Boolean(track.isSupported || (isBitmapCodec(track.codec) && appConfig.value?.ocrEnabled))
})

const startDisabledReason = computed(() => {
  if (launching.value) return launching.value === 'queue' ? '正在加入队列，请稍候。' : '正在创建任务，请稍候。'
  if (!selectedFile.value) return '请先从文件列表选择视频或字幕文件。'
  if (isSubtitleFile.value) return ''
  if (pendingTracks.value) return '正在分析字幕轨道，请稍候。'
  if (useAsr.value) {
    if (!appConfig.value?.asrEnabled) return '请先在设置中启用语音识别。'
    if (selectedAudioTrackIndex.value === null) return '请选择用于语音识别的音频轨道。'
    return ''
  }
  if (!tracks.value.length) return '未找到可处理的字幕轨道，可尝试启用语音识别。'
  const track = tracks.value.find((item: any) => item.index === selectedTrackIndex.value)
  if (!track) return '请选择要翻译的字幕轨道。'
  if (!track.isSupported && !(isBitmapCodec(track.codec) && appConfig.value?.ocrEnabled)) {
    return '所选轨道格式不受支持，请启用图像字幕 OCR 或改用语音识别。'
  }
  return ''
})

const workflowStage = computed(() => {
  if (!selectedFile.value) return 1
  return canStartTask.value ? 3 : 2
})

const workflowSteps = computed(() => {
  const stage = workflowStage.value
  return [
    { id: 'select', number: 1, label: '选择视频或字幕' },
    { id: 'configure', number: 2, label: '选择轨道与输出设置' },
    { id: 'start', number: 3, label: '开始翻译' }
  ].map((step) => ({
    ...step,
    state: step.number < stage ? 'done' : step.number === stage ? 'current' : 'upcoming'
  }))
})

const currentWorkflowStepLabel = computed(() => (
  workflowSteps.value.find(step => step.state === 'current')?.label || '选择视频或字幕'
))

const workflowPopoverOpen = ref(false)
const fileSearchInput = ref<any>(null)
const workflowProgressPercent = computed(() => Math.round((workflowStage.value / workflowSteps.value.length) * 100))
const workflowStepIcon = computed(() => {
  const step = workflowSteps.value.find(item => item.state === 'current')
  if (step?.id === 'configure') return 'i-lucide-sliders-horizontal'
  if (step?.id === 'start') return 'i-lucide-play'
  return 'i-lucide-folder-search'
})
const workflowContextText = computed(() => {
  if (batchMode.value && selectedFileCount.value) return `已选择 ${selectedFileCount.value} 个文件`
  if (selectedFile.value) return `已选择 ${selectedFile.value.name}`
  return '尚未选择文件'
})

async function focusFileSearch() {
  workflowPopoverOpen.value = false
  await nextTick()
  await nextTick()
  fileSearchInput.value?.inputRef?.focus?.()
}

function selectWorkflowTab(tab: 'tracks' | 'settings' | 'output') {
  rightTab.value = tab
  workflowPopoverOpen.value = false
}

function startWorkflowTask() {
  workflowPopoverOpen.value = false
  void startTask(false)
}

const subtitlePreviewSource = computed(() => {
  const file = selectedFile.value
  if (!file || file.isDir || isSubtitleFile.value || !file.path) return undefined
  return { filePath: file.path, rootId: file.rootId || activeRootId.value }
})

const {
  profile: seriesProfile,
  inferredTitle: seriesInferredTitle,
  loading: seriesProfileLoading,
  load: loadSeriesProfile,
  save: saveSeriesProfile,
  reset: resetSeriesProfile
} = useSeriesProfile()

const seriesMemoryOpen = ref(false)
const seriesSaving = ref(false)
const seriesForm = reactive({ title: '', background: '', summary: '' })
const seriesGlossaryRows = ref<Array<{ key: string, value: string }>>([])
const autoFilledTitle = ref('')
const autoFilledBackground = ref('')
const seriesAutofillSuppressed = ref(false)
const metadataSearchOpen = ref(false)
const metadataSearchQuery = ref('')
const metadataSearching = ref(false)
const metadataClearing = ref(false)

const showSeriesMemory = computed(() => !!selectedFile.value && !isSubtitleFile.value && !batchMode.value)

function applySeriesAutofill(profile: SeriesProfile | null) {
  if (profile && seriesAutofillSuppressed.value) return
  if (!profile) {
    if (autoFilledTitle.value && options.value.contentTitle === autoFilledTitle.value) {
      options.value.contentTitle = ''
      autoFilledTitle.value = ''
    }
    if (autoFilledBackground.value && options.value.contentBackground === autoFilledBackground.value) {
      options.value.contentBackground = ''
      autoFilledBackground.value = ''
    }
    return
  }

  const nextTitle = profile.title || ''
  if (!options.value.contentTitle.trim() || options.value.contentTitle === autoFilledTitle.value) {
    options.value.contentTitle = nextTitle
    autoFilledTitle.value = nextTitle
  }

  const nextBackground = profile.background || ''
  if (!options.value.contentBackground.trim() || options.value.contentBackground === autoFilledBackground.value) {
    options.value.contentBackground = nextBackground
    autoFilledBackground.value = nextBackground
  }
}

function resetSeriesMemory() {
  resetSeriesProfile()
  seriesAutofillSuppressed.value = false
  applySeriesAutofill(null)
}

function openMetadataSearch() {
  if (!selectedFile.value) return
  metadataSearchQuery.value = ''
  metadataSearchOpen.value = true
}

async function searchMetadata() {
  if (!selectedFile.value || metadataSearching.value) return
  metadataSearching.value = true
  try {
    const result: any = await $fetch('/api/metadata/search', {
      method: 'POST',
      body: {
        filePath: selectedFile.value.path,
        rootId: selectedFile.value.rootId || activeRootId.value,
        query: metadataSearchQuery.value.trim() || undefined
      }
    })
    const metadata = result?.metadata
    if (!metadata) throw new Error('未匹配到 TMDB 结果')
    options.value.contentTitle = String(metadata.title || '')
    options.value.contentBackground = String(metadata.overview || '')
    autoFilledTitle.value = options.value.contentTitle
    autoFilledBackground.value = options.value.contentBackground
    seriesAutofillSuppressed.value = true
    metadataSearchOpen.value = false
    toast.add({
      title: '已匹配 TMDB 元数据',
      description: metadata.season && metadata.episode
        ? `${metadata.title} · S${String(metadata.season).padStart(2, '0')}E${String(metadata.episode).padStart(2, '0')}`
        : String(metadata.title || ''),
      color: 'success'
    })
  } catch (error: any) {
    toast.add({ title: 'TMDB 搜索失败', description: error?.data?.message || error?.message || '未匹配到结果', color: 'warning' })
  } finally {
    metadataSearching.value = false
  }
}

async function clearMetadataFields() {
  if (metadataClearing.value) return
  metadataClearing.value = true
  const file = selectedFile.value
  const hadSeriesProfile = Boolean(seriesProfile.value)
  try {
    options.value.contentTitle = ''
    options.value.contentBackground = ''
    autoFilledTitle.value = ''
    autoFilledBackground.value = ''
    seriesAutofillSuppressed.value = true

    let seriesCleared = false
    if (file && hadSeriesProfile) {
      try {
        await saveSeriesProfile({
          rootId: file.rootId || activeRootId.value,
          filePath: file.path,
          title: '',
          background: '',
          summary: ''
        })
        seriesCleared = true
      } catch (error) {
        clientWarn('Series', 'Failed to clear series metadata:', error)
      }
    }

    toast.add({
      title: '已清空片名与剧情背景',
      description: hadSeriesProfile
        ? (seriesCleared ? '同时清空了该系列已保存的标题、背景和摘要。' : '当前字段已清空，但系列记忆清理失败，请稍后重试或在“编辑系列记忆”中处理。')
        : '当前任务不会再自动填充，切换文件后恢复系列记忆。',
      color: hadSeriesProfile && !seriesCleared ? 'warning' : 'success'
    })
  } finally {
    metadataClearing.value = false
  }
}

async function loadSeriesMemory(node: FileNode) {
  if (node.isDir || batchMode.value) {
    resetSeriesProfile()
    return
  }
  const result = await loadSeriesProfile(node.rootId || activeRootId.value, node.path)
  if (!result) return
  applySeriesAutofill(result.profile)
}

function openSeriesMemoryDialog() {
  if (!selectedFile.value || isSubtitleFile.value) return
  seriesForm.title = seriesProfile.value?.title || seriesInferredTitle.value || options.value.contentTitle || ''
  seriesForm.background = seriesProfile.value?.background || options.value.contentBackground || ''
  seriesForm.summary = seriesProfile.value?.summary || ''
  const glossary = seriesProfile.value?.glossary || {}
  seriesGlossaryRows.value = Object.entries(glossary).map(([key, value]) => ({ key, value: String(value) }))
  seriesMemoryOpen.value = true
}

function addSeriesGlossaryRow() {
  seriesGlossaryRows.value.push({ key: '', value: '' })
}

function removeSeriesGlossaryRow(index: number) {
  seriesGlossaryRows.value.splice(index, 1)
}

async function saveSeriesMemory() {
  const file = selectedFile.value
  if (!file || isSubtitleFile.value) return
  const glossary: Record<string, string> = {}
  for (const row of seriesGlossaryRows.value) {
    const key = row.key.trim()
    if (key) glossary[key] = row.value
  }
  const rootId = file.rootId || activeRootId.value
  seriesSaving.value = true
  try {
    const next = await saveSeriesProfile({
      rootId,
      filePath: file.path,
      title: seriesForm.title.trim(),
      background: seriesForm.background.trim(),
      summary: seriesForm.summary.trim(),
      glossary
    })
    if (next && selectedFile.value?.path === file.path) applySeriesAutofill(next)
    seriesMemoryOpen.value = false
    toast.add({ title: toastText.success, description: '系列记忆已保存', color: 'success' })
  } catch (e: any) {
    toast.add({ title: toastText.error, description: e?.data?.message || e?.message || '无法保存系列记忆', color: 'error' })
  } finally {
    seriesSaving.value = false
  }
}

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
    activeMobileTab.value = 'settings'
    rightTab.value = 'tracks'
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

async function startTask(silent = false) {
  if (!selectedFile.value) return
  if (isSubtitleFile.value) {
    // external subtitle
  } else if (useAsr.value) {
    if (selectedAudioTrackIndex.value === null) return
  } else if (selectedTrackIndex.value === null) {
    return
  }
  const selectedTrack = tracks.value.find((track: any) => track.index === selectedTrackIndex.value)
  const selectedIsOcr = !useAsr.value && isBitmapCodec(selectedTrack?.codec || '')
  launching.value = silent ? 'queue' : 'start'
  try {
    const res = await $fetch<{ taskId?: string, reusedActive?: number }>('/api/task', {
      method: 'POST',
      body: {
        filePath: selectedFile.value.path,
        rootId: selectedFile.value.rootId || activeRootId.value,
        sourceType: isSubtitleFile.value ? 'external' : useAsr.value ? 'asr' : selectedIsOcr ? 'ocr' : 'embedded',
        trackIndex: isSubtitleFile.value ? 0 : useAsr.value ? selectedAudioTrackIndex.value : selectedTrackIndex.value,
        ...options.value
      }
    })
    const reused = Number(res.reusedActive || 0) > 0
    toast.add({
      title: reused ? '已复用运行中任务' : (silent ? '已加入队列' : '任务已创建'),
      description: reused ? '相同文件和输出设置的任务正在运行，已直接打开原任务' : (silent ? '可前往「任务历史」查看进度' : '正在打开任务详情'),
      color: 'success'
    })
    if (silent) {
      selectedFile.value = null
      tracks.value = []
      subtitlePreview.value = []
    } else {
      navigateTo(`/task/${res.taskId}`)
    }
  } catch (e: any) {
    toast.add({ title: '创建失败', description: e?.data?.message || e?.message || '无法开始翻译任务', color: 'error' })
  } finally {
    launching.value = ''
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function handleSplitterKeydown(event: KeyboardEvent) {
  const allowed = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
  if (!allowed.includes(event.key)) return
  event.preventDefault()
  if (event.key === 'Home') leftPaneWidth.value = 34
  else if (event.key === 'End') leftPaneWidth.value = 66
  else {
    const step = event.shiftKey ? 5 : 2
    leftPaneWidth.value = clamp(leftPaneWidth.value + (event.key === 'ArrowRight' ? step : -step), 34, 66)
  }
  persistLayout()
}

function handleResize(event: MouseEvent) {
  if (!resizeMode.value) return
  if (resizeMode.value === 'main' && layoutRef.value) {
    const rect = layoutRef.value.getBoundingClientRect()
    const percent = ((event.clientX - rect.left) / rect.width) * 100
    leftPaneWidth.value = clamp(percent, 34, 66)
    return
  }
}

function stopResize() {
  persistLayout()
  resizeMode.value = null
}

function resetLayout() {
  leftPaneWidth.value = 50
  persistLayout()
}

function persistLayout() {
  if (!import.meta.client) return
  localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ leftPaneWidth: leftPaneWidth.value }))
}

const resizeHint = computed(() => {
  if (resizeMode.value === 'main') {
    const left = Math.round(leftPaneWidth.value)
    return `左右布局：${left}% / ${100 - left}%`
  }
  return ''
})

onMounted(async () => {
  if (import.meta.client) {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY)
    if (raw) {
      try {
        const parsed = JSON.parse(raw)
        if (typeof parsed.leftPaneWidth === 'number') leftPaneWidth.value = clamp(parsed.leftPaneWidth, 34, 66)
      } catch {
        // ignore invalid cache
      }
    }

    const treeStateRaw = localStorage.getItem(TREE_STATE_STORAGE_KEY)
    if (treeStateRaw) {
      try {
        const parsed = JSON.parse(treeStateRaw)
        if (parsed && typeof parsed === 'object') {
          expandedTreeState.value = Object.fromEntries(
            Object.entries(parsed).map(([rootId, keys]) => [rootId, Array.isArray(keys) ? keys.filter(item => typeof item === 'string') : []])
          )
        }
      } catch {
        // ignore invalid cache
      }
    }

    if (activeRootId.value && files.value.length) {
      await restoreExpandedDirectories(activeRootId.value)
    }
  }
  window.addEventListener('mousemove', handleResize)
  window.addEventListener('mouseup', stopResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('mousemove', handleResize)
  window.removeEventListener('mouseup', stopResize)
})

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
