<template>
  <AppContainer size="wide" class="space-y-4">
    <PageHeader
      title="字幕核对"
      description="筛选、重译、修正并预览最终字幕。"
      :breadcrumb="[{ label: '翻译历史', icon: 'i-lucide-history', to: '/history' }, { label: '字幕核对' }]"
    >
      <template #actions>
        <UButton icon="i-lucide-help-circle" color="neutral" variant="ghost" size="sm" aria-label="操作指南" title="操作指南" @click="guideOpen = true" />
        <UButton
          :label="proofreadIssueCount ? `AI 校对 ${proofreadIssueCount}` : 'AI 校对'"
          icon="i-lucide-sparkles"
          color="primary"
          variant="soft"
          size="sm"
          title="只生成术语与一致性建议，不会自动修改字幕"
          @click="openProofread"
        />
        <UPopover v-model:open="moreMenuOpen" :content="{ align: 'end' }">
          <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" size="sm" aria-label="更多操作" title="更多操作" />
          <template #content>
            <div class="w-56 p-1">
              <UButton label="历史版本 / A/B" icon="i-lucide-history" color="neutral" variant="ghost" class="w-full justify-start" @click="moreMenuOpen = false; openVersions()" />
              <UButton label="返回任务" icon="i-lucide-arrow-left" color="neutral" variant="ghost" class="w-full justify-start" :to="`/task/${taskId}`" @click="moreMenuOpen = false" />
              <div class="my-1 h-px w-full bg-gray-100 dark:bg-gray-800" />
              <p class="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-error-600 dark:text-error-400">危险操作</p>
              <UButton label="放弃成果" icon="i-lucide-trash-2" color="error" variant="ghost" class="w-full justify-start" :disabled="reviewBusy" @click="moreMenuOpen = false; discardReview()" />
            </div>
          </template>
        </UPopover>
        <span class="mx-0.5 hidden h-5 w-px bg-gray-200 dark:bg-gray-700 sm:block" />
        <UPopover v-model:open="exportSettingsOpen" :content="{ align: 'end' }">
          <UButton icon="i-lucide-sliders-horizontal" label="导出设置" color="neutral" variant="ghost" size="sm" title="设置导出模式、字幕样式和格式" />
          <template #content>
            <div class="max-h-[70vh] w-80 max-w-[calc(100vw-2rem)] space-y-2 overflow-y-auto p-3">
              <div class="flex items-center justify-between gap-2">
                <p class="app-section-title">导出设置</p>
                <UButton label="预览" icon="i-lucide-eye" size="xs" color="neutral" variant="ghost" @click="exportSettingsOpen = false; openPreview()" />
              </div>
              <div class="app-field-row">
                <UFormField label="导出模式" class="w-full">
                  <USelect v-model="exportMode" :items="exportModeItems" size="sm" class="w-full" />
                </UFormField>
              </div>
              <div class="app-field-row">
                <UFormField label="字幕样式" class="w-full">
                  <USelect v-model="exportStyle" :items="exportStyleItems" size="sm" class="w-full" />
                </UFormField>
              </div>
              <div class="app-field-row">
                <UFormField label="导出格式" class="w-full">
                  <USelect v-model="exportFormat" :items="exportFormatItems" size="sm" class="w-full" />
                </UFormField>
              </div>
              <div class="app-field-row">
                <UFormField label="双语布局" class="w-full">
                  <USelect v-model="bilingualLayout" :items="bilingualLayoutItems" size="sm" class="w-full" :disabled="exportMode !== 'bilingual'" />
                </UFormField>
              </div>
              <UButton label="高级样式" icon="i-lucide-palette" size="xs" color="primary" variant="soft" class="w-full justify-center" @click="exportSettingsOpen = false; styleDrawerOpen = true" />
              <p class="app-caption">导出前自动保存；文件以「最终导出」列为准。</p>
            </div>
          </template>
        </UPopover>
        <UButton label="导出结果" color="primary" size="md" :loading="exporting" :disabled="reviewBusy" title="先保存当前修改，再生成字幕文件并返回任务页" @click="exportReviewed" />
      </template>
    </PageHeader>

    <div v-if="taskMeta.outputMode === 'original' && summary.total > 0" class="app-info-banner app-info-warning">
      该任务为「仅原文字幕」：核对页用于查看、编辑和导出原始字幕。重译 / AI 校对会调用翻译模型，是否使用由你决定。
    </div>

    <div v-if="reviewError && entries.length" class="app-info-banner app-info-error flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0">
        <p class="font-medium">核对数据刷新失败</p>
        <p class="mt-0.5 break-all opacity-80">{{ reviewError }}</p>
      </div>
      <UButton label="重试" icon="i-lucide-refresh-cw" size="sm" color="error" variant="soft" :loading="reviewLoading" @click="retryLoadReview" />
    </div>

    <div v-if="clipUrl" class="space-y-2 rounded-2xl border border-primary-100 bg-primary-50/60 p-3 dark:border-primary-900/40 dark:bg-primary-950/20">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-semibold text-primary-800 dark:text-primary-200">音频片段 #{{ clipEntryId }} · {{ clipRangeText }}</p>
        <UButton icon="i-lucide-x" size="xs" color="neutral" variant="ghost" aria-label="关闭音频片段" @click="closeClip" />
      </div>
      <audio ref="audioEl" :src="clipUrl" controls autoplay class="w-full" aria-label="字幕音频片段"></audio>
    </div>

    <ReviewWaveform
      v-if="!reviewLoading && entries.length && focusedSubtitleId"
      :task-id="taskId"
      :entries="entries"
      :focused-subtitle-id="focusedSubtitleId"
      @seek="playAt"
      @update:time="applyWaveformTime"
    />

    <section aria-label="筛选与搜索">
      <div class="app-toolbar-card">
        <div class="flex w-full min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          <UInput v-model="searchQuery" icon="i-lucide-search" size="sm" placeholder="搜索原文 / 译文 / 编号" class="w-full sm:w-64" aria-label="搜索字幕内容" />
          <div class="flex min-w-0 flex-wrap items-center gap-2" role="toolbar" aria-label="筛选与搜索">
            <UButton
              :label="`需要处理 ${contentCounts.needsAttention}`"
              size="sm"
              color="warning"
              :variant="contentFilter === 'needs_attention' ? 'soft' : 'ghost'"
              :aria-pressed="contentFilter === 'needs_attention'"
              title="空译文、同文、待核对、低质量、低置信度或有核对原因的条目"
              @click="toggleFilterPreset('needs_attention')"
            />
            <UButton
              :label="`未翻译 / 同文 ${contentCounts.untranslated}`"
              size="sm"
              color="error"
              :variant="contentFilter === 'untranslated' ? 'soft' : 'ghost'"
              :aria-pressed="contentFilter === 'untranslated'"
              title="译文为空，或译文与原文完全相同"
              @click="toggleFilterPreset('untranslated')"
            />
            <UPopover v-model:open="filterPanelOpen" :content="{ align: 'start' }">
              <UButton
                label="筛选"
                icon="i-lucide-sliders-horizontal"
                size="sm"
                color="neutral"
                :variant="advancedFilterCount ? 'soft' : 'ghost'"
                :title="advancedFilterCount ? `已启用 ${advancedFilterCount} 个高级筛选` : '打开高级筛选'"
              />
              <template #content>
                <div class="max-h-[70vh] w-[22rem] max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto p-3">
                  <div class="flex items-center justify-between gap-2">
                    <p class="app-section-title">高级筛选</p>
                    <UButton label="重置" icon="i-lucide-filter-x" size="xs" color="neutral" variant="ghost" :disabled="!advancedFilterCount" @click="resetAdvancedFilters" />
                  </div>
                  <div class="flex flex-wrap gap-1.5" role="group" aria-label="快捷筛选">
                    <UButton
                      v-if="proofreadIssueCount"
                      :label="`AI 问题 ${proofreadIssueCount}`"
                      size="xs"
                      color="warning"
                      :variant="proofreadIssueFilter !== 'all' ? 'soft' : 'ghost'"
                      :aria-pressed="proofreadIssueFilter !== 'all'"
                      title="只看 AI 一致性问题涉及的字幕"
                      @click="toggleProofreadIssueFilter"
                    />
                    <UButton
                      label="低质量"
                      size="xs"
                      color="warning"
                      :variant="qualityFilter === 'low' ? 'soft' : 'ghost'"
                      :aria-pressed="qualityFilter === 'low'"
                      title="质量分低于设置阈值"
                      @click="toggleFilterPreset('low_quality')"
                    />
                    <UButton
                      label="待保存"
                      size="xs"
                      color="neutral"
                      :variant="statusFilter === 'dirty' ? 'soft' : 'ghost'"
                      :aria-pressed="statusFilter === 'dirty'"
                      title="只看尚未保存的修改"
                      @click="toggleFilterPreset('dirty')"
                    />
                  </div>
                  <div class="space-y-2">
                    <div class="app-field-row">
                      <UFormField label="状态筛选" class="w-full">
                        <USelect v-model="statusFilter" :items="statusFilterItems" size="sm" class="w-full" />
                      </UFormField>
                    </div>
                    <div class="app-field-row">
                      <UFormField label="内容筛选" class="w-full">
                        <USelect v-model="contentFilter" :items="contentFilterItems" size="sm" class="w-full" />
                      </UFormField>
                    </div>
                    <div class="app-field-row">
                      <UFormField label="原因筛选" class="w-full">
                        <USelect v-model="reasonFilter" :items="reasonFilterItems" size="sm" class="w-full" />
                      </UFormField>
                    </div>
                    <div class="app-field-row">
                      <UFormField label="ASR 置信度" class="w-full">
                        <USelect v-model="confidenceFilter" :items="confidenceFilterItems" size="sm" class="w-full" />
                      </UFormField>
                    </div>
                    <div class="app-field-row">
                      <UFormField label="翻译质量" class="w-full">
                        <USelect v-model="qualityFilter" :items="qualityFilterItems" size="sm" class="w-full" />
                      </UFormField>
                    </div>
                    <div v-if="proofreadIssueCount" class="app-field-row">
                      <UFormField label="AI 校对问题" class="w-full">
                        <USelect v-model="proofreadIssueFilter" :items="proofreadIssueFilterItems" size="sm" class="w-full" />
                      </UFormField>
                    </div>
                  </div>
                </div>
              </template>
            </UPopover>
            <UButton v-if="hasActiveFilters" label="清空筛选" icon="i-lucide-filter-x" size="sm" color="neutral" variant="ghost" @click="resetFilters" />
          </div>
        </div>
      </div>
    </section>

    <div class="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div class="min-w-0 space-y-4">
        <div class="app-toolbar-card xl:sticky xl:top-3 xl:z-30">
          <div class="app-toolbar-row min-w-0">
            <span class="app-pill app-pill-neutral">已选 {{ selectedEntries.length }}</span>
            <span v-if="dirtyCount > 0" class="app-pill app-pill-warning">待保存 {{ dirtyCount }}</span>
            <span v-if="hasActiveFilters" class="app-pill app-pill-primary">已启用 {{ activeFilterCount }} 个筛选</span>
          </div>

          <div class="app-toolbar-row min-w-0 sm:justify-end" role="toolbar" aria-label="批量操作">
            <UPopover :content="{ align: 'end' }">
              <UButton label="选择" icon="i-lucide-list-checks" size="xs" color="neutral" variant="ghost" title="全选、反选或清空选择" />
              <template #content>
                <div class="w-44 space-y-1 p-2">
                  <UButton label="全选筛选结果" icon="i-lucide-check-check" size="xs" color="neutral" variant="ghost" class="w-full justify-start" title="选中当前筛选出的所有条目（跨页生效）" @click="selectVisible" />
                  <UButton label="反选" icon="i-lucide-repeat-2" size="xs" color="neutral" variant="ghost" class="w-full justify-start" title="反转当前筛选结果的选中状态" @click="invertVisibleSelection" />
                  <UButton label="清空选择" icon="i-lucide-x" size="xs" color="neutral" variant="ghost" class="w-full justify-start" @click="clearSelection" />
                </div>
              </template>
            </UPopover>
            <span class="mx-1 hidden h-4 w-px bg-gray-200 dark:bg-gray-700 sm:block" />
            <UButton label="重译选中" size="xs" color="primary" variant="soft" :loading="retranslating" :disabled="!selectedEntries.length || retranslateBusy" title="对已勾选条目调用模型重译；会覆盖当前译文和最终导出" @click="retranslateSelected" />
            <UButton label="重译筛选" size="xs" color="primary" variant="ghost" :loading="retranslating" :disabled="retranslateBusy" title="直接重译当前筛选出的全部条目" @click="retranslateFiltered" />
            <span v-if="retranslating && retranslateProgress" class="app-meta font-medium text-primary-700 dark:text-primary-300">{{ retranslateProgress.completed }} / {{ retranslateProgress.total }} 块</span>
            <template v-if="selectedEntries.length">
              <span class="mx-1 hidden h-4 w-px bg-gray-200 dark:bg-gray-700 sm:block" />
              <UButton label="所选上移" icon="i-lucide-arrow-up" size="xs" color="neutral" variant="soft" title="把选中条目整体上移一位" @click="moveSelectedUp" />
              <UButton label="所选下移" icon="i-lucide-arrow-down" size="xs" color="neutral" variant="soft" title="把选中条目整体下移一位" @click="moveSelectedDown" />
              <UPopover :content="{ align: 'end' }">
                <UButton label="顺序" icon="i-lucide-list-ordered" size="xs" color="neutral" variant="ghost" title="置顶或置底所选条目" />
                <template #content>
                  <div class="w-52 max-w-[calc(100vw-2rem)] space-y-1 p-2">
                    <p class="section-title px-2 py-1">顺序调整</p>
                    <UButton label="置顶所选" icon="i-lucide-chevrons-up" size="xs" color="neutral" variant="ghost" class="w-full justify-start" @click="moveSelectedToEdge('top')" />
                    <UButton label="置底所选" icon="i-lucide-chevrons-down" size="xs" color="neutral" variant="ghost" class="w-full justify-start" @click="moveSelectedToEdge('bottom')" />
                  </div>
                </template>
              </UPopover>
              <UPopover :content="{ align: 'end' }">
                <UButton label="时间轴" icon="i-lucide-clock" size="xs" color="neutral" variant="ghost" title="整体调整全部字幕的时间" />
                <template #content>
                  <div class="w-64 max-w-[calc(100vw-2rem)] space-y-2 p-3">
                    <p class="app-section-title">整体时间偏移</p>
                    <div class="app-field-row">
                      <UInput v-model.number="timeOffsetSeconds" type="number" step="0.1" size="xs" class="min-w-0 flex-1" aria-label="时间偏移秒数" placeholder="秒" />
                      <UButton label="应用偏移" size="xs" color="primary" variant="soft" @click="applyTimeOffset(timeOffsetSeconds)" />
                    </div>
                    <div class="flex gap-1">
                      <UButton label="-0.5s" size="xs" color="neutral" variant="soft" @click="applyTimeOffset(-0.5)" />
                      <UButton label="+0.5s" size="xs" color="neutral" variant="soft" @click="applyTimeOffset(0.5)" />
                    </div>
                    <p class="app-caption">作用于全部已加载条目，保存后生效。</p>
                  </div>
                </template>
              </UPopover>
              <UPopover :content="{ align: 'end' }">
                <UButton label="文本" icon="i-lucide-text-cursor-input" size="xs" color="neutral" variant="ghost" title="恢复译文或平移导出文本" />
                <template #content>
                  <div class="w-60 max-w-[calc(100vw-2rem)] space-y-1 p-2">
                    <p class="section-title px-2 py-1">导出文本</p>
                    <UButton label="恢复译文" icon="i-lucide-rotate-ccw" size="xs" color="primary" variant="ghost" class="w-full justify-start" @click="batchRestoreTranslated" />
                    <UButton label="导出文本上移" icon="i-lucide-arrow-up" size="xs" color="primary" variant="ghost" class="w-full justify-start" @click="shiftAllCol('finalText', -1)" />
                    <UButton label="导出文本下移" icon="i-lucide-arrow-down" size="xs" color="primary" variant="ghost" class="w-full justify-start" @click="shiftAllCol('finalText', 1)" />
                    <p class="section-title px-2 pb-1 pt-2">译文平移</p>
                    <UButton label="从选中处上移" icon="i-lucide-arrow-up" size="xs" color="neutral" variant="ghost" class="w-full justify-start" @click="shiftAllCol('translatedText', -1)" />
                    <UButton label="从选中处下移" icon="i-lucide-arrow-down" size="xs" color="neutral" variant="ghost" class="w-full justify-start" @click="shiftAllCol('translatedText', 1)" />
                    <UButton label="选区内上移" icon="i-lucide-arrow-up" size="xs" color="neutral" variant="ghost" class="w-full justify-start" @click="batchShiftCol('translatedText', -1)" />
                    <UButton label="选区内下移" icon="i-lucide-arrow-down" size="xs" color="neutral" variant="ghost" class="w-full justify-start" @click="batchShiftCol('translatedText', 1)" />
                  </div>
                </template>
              </UPopover>
              <UButton label="设为原文" size="xs" color="warning" variant="ghost" title="只把选中条目的最终导出设为原文，不改变当前译文" @click="applyBulkOriginal" />
            </template>
            <span class="mx-1 hidden h-4 w-px bg-gray-200 dark:bg-gray-700 sm:block" />
            <UButton label="保存修改" icon="i-lucide-save" size="sm" color="primary" :loading="saving" :disabled="dirtyCount === 0 || reviewBusy" title="写入核对数据，但不会生成字幕文件" @click="saveChanges()" />
          </div>
        </div>

        <div class="app-card overflow-hidden">
          <AppPagination
            v-model:page="currentPage"
            v-model:page-size="pageSize"
            :total-pages="totalPages"
            :total="filteredEntries.length"
            :page-size-options="pageSizeItems"
            class="gap-2 border-b border-gray-100 px-3 py-2 dark:border-gray-800"
          >
            <template #summary>共 {{ summary.total }} 条 · 筛选结果 {{ filteredEntries.length }} 条 · 第 {{ currentPage }} / {{ totalPages }} 页</template>
          </AppPagination>

          <div class="divide-y divide-gray-100 dark:divide-gray-800 xl:max-h-[calc(100vh-12rem)] xl:overflow-y-auto">
            <ReviewEntryCard
              v-for="entry in pagedEntries"
              :key="entry.subtitleId"
              v-memo="[entry.finalText, entry.translatedText, entry.originalText, entry.reviewStatus, entry.reviewReasons?.join(','), entry.selected, entry.edited, entry.asrConfidence, entry.qualityScore, entry.qualityIssues?.join(','), entry.startTime, entry.endTime, focusedSubtitleId === String(entry.subtitleId), retranslatingSingleId, qualityThreshold, proofreadRevision]"
              :id="`review-entry-${entry.subtitleId}`"
              tabindex="-1"
              :entry="entry"
              :focused="focusedSubtitleId === String(entry.subtitleId)"
              :proofread-issues="proofreadIssueList(entry)"
              :quality-threshold="qualityThreshold"
              :retranslating="retranslatingSingleId === entry.subtitleId"
              @toggle-select="onCheckboxClick"
              @move-up="moveUp"
              @move-down="moveDown"
              @play="playClip"
              @retranslate="retranslateSingle"
              @shift-translation="shiftTranslation"
              @shift-final="shiftFinal"
              @restore-translated="restoreTranslated"
              @use-original="useOriginal"
              @update-final="updateFinalText"
              @update-time="updateEntryTime"
            />

            <div v-if="reviewLoading && !entries.length" class="app-empty">
              <UIcon name="i-lucide-loader-2" class="mx-auto h-6 w-6 animate-spin text-primary-500" />
              <p class="app-caption mt-2">正在加载核对数据...</p>
            </div>
            <AppEmptyState
              v-else-if="reviewError && !entries.length"
              icon="i-lucide-circle-alert"
              title="核对数据加载失败"
              :description="reviewError"
              tone="error"
            >
              <template #actions>
                <UButton label="重试" size="xs" color="primary" variant="soft" :loading="reviewLoading" @click="retryLoadReview" />
              </template>
            </AppEmptyState>
            <AppEmptyState
              v-else-if="!filteredEntries.length && summary.total === 0"
              icon="i-lucide-inbox"
              title="该任务没有可核对的字幕数据"
              description="任务可能未完成、已取消，或尚未生成核对记录。"
            >
              <template #actions>
                <UButton label="返回任务" size="xs" color="neutral" variant="soft" :to="`/task/${taskId}`" />
              </template>
            </AppEmptyState>
            <AppEmptyState
              v-else-if="!filteredEntries.length"
              icon="i-lucide-filter-x"
              title="当前筛选下暂无字幕条目"
              description="调整筛选条件后再试。"
            >
              <template #actions>
                <UButton label="重置筛选" size="xs" color="neutral" variant="soft" @click="resetFilters" />
              </template>
            </AppEmptyState>
          </div>
        </div>
      </div>

      <div class="app-card hidden max-h-[calc(100vh-2rem)] flex-col overflow-hidden xl:sticky xl:top-4 xl:flex">
        <div class="app-toolbar-row gap-1 border-b border-gray-100 p-2 dark:border-gray-800">
          <button
            type="button"
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors"
            :aria-pressed="rightPanelTab === 'preview'"
            :class="rightPanelTab === 'preview' ? 'bg-primary-50 text-primary-700 dark:bg-primary-500/10 dark:text-primary-300' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'"
            @click="rightPanelTab = 'preview'"
          >
            实时预览
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors"
            :aria-pressed="rightPanelTab === 'proofread'"
            :class="rightPanelTab === 'proofread' ? 'bg-primary-50 text-primary-700 dark:bg-primary-500/10 dark:text-primary-300' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'"
            @click="switchRightPanel('proofread')"
          >
            AI 校对
            <span v-if="proofreadIssueCount" class="app-pill app-pill-warning">{{ proofreadIssueCount }}</span>
          </button>
          <UButton v-if="rightPanelTab === 'preview'" label="刷新" size="xs" color="neutral" variant="ghost" class="ml-auto" :loading="previewLoading" @click="loadPreview" />
        </div>

        <div v-if="rightPanelTab === 'preview'" class="min-h-0 flex-1 overflow-y-auto">
          <div class="app-toolbar-row gap-2 border-b border-gray-100 px-3 py-2 dark:border-gray-800">
            <USelect v-model="previewFormat" :items="previewFormatItems" size="xs" class="w-24" aria-label="预览格式" />
            <USelect v-model="bilingualLayout" :items="bilingualLayoutItems" size="xs" class="w-32" aria-label="双语布局" />
            <span class="app-meta">{{ previewFormat === 'ass' ? 'ASS 样式预览' : previewFormat === 'vtt' ? 'VTT 文本预览' : previewFormat === 'ttml' ? 'TTML 预览' : 'SRT 文本预览' }}</span>
          </div>
          <div class="p-3">
            <div v-if="previewLoading" class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
              <UIcon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" /> 正在生成预览...
            </div>
            <pre v-else tabindex="0" aria-label="字幕预览内容" class="max-h-[calc(100vh-12rem)] overflow-y-auto whitespace-pre-wrap break-words text-xs leading-5 text-gray-800 dark:text-gray-100">{{ previewContent || '暂无预览内容' }}</pre>
          </div>
        </div>

        <div v-if="rightPanelTab === 'proofread'" class="min-h-0 flex-1 overflow-y-auto">
          <ReviewProofreadPanel
            :kind="proofreadKind"
            :state="proofreadStates[proofreadKind]"
            :glossary="(appConfig as any)?.glossary || {}"
            :issue-types="proofreadIssueTypes"
            :issue-count="proofreadIssueCount"
            :issue-filter="proofreadIssueFilter"
            :applying-terms="applyingTerms"
            :other-terms="proofreadKind === 'consistency' ? (proofreadStates.glossary.result?.terms || []) : []"
            @update:kind="switchProofreadKind"
            @generate="(refresh) => generateProofread(proofreadKind, refresh)"
            @focus-issue="focusIssue"
            @focus-subtitle="focusSubtitle"
            @filter-issues="filterProofreadIssues"
            @select-issues="selectProofreadIssues"
            @retranslate-issues="retranslateProofreadIssues"
            @apply-term="applyProofreadTerm"
            @apply-terms="applyProofreadTerms"
          />
        </div>
      </div>
    </div>

    <div class="h-24 xl:hidden" aria-hidden="true" />
    <AppStickyBar class="!fixed inset-x-3 z-40 xl:hidden">
      <template #info>
        <div class="flex flex-wrap items-center gap-2">
          <span class="app-pill app-pill-warning">待保存 {{ dirtyCount }}</span>
          <span v-if="selectedEntries.length" class="app-pill app-pill-neutral">已选 {{ selectedEntries.length }}</span>
          <span v-if="hasActiveFilters" class="app-pill app-pill-primary">已启用 {{ activeFilterCount }} 个筛选</span>
        </div>
      </template>
      <template #actions>
        <UButton
          label="保存修改"
          icon="i-lucide-save"
          size="md"
          color="primary"
          :loading="saving"
          :disabled="dirtyCount === 0 || reviewBusy"
          @click="saveChanges()"
        />
        <UButton
          label="导出结果"
          icon="i-lucide-download"
          size="md"
          color="primary"
          variant="soft"
          :loading="exporting"
          :disabled="reviewBusy"
          @click="exportReviewed"
        />
      </template>
    </AppStickyBar>

    <USlideover v-model:open="versionsOpen" title="版本与 A/B" description="回滚只修改核对工作区，不会覆盖已导出的文件。" :ui="{ content: 'w-full sm:max-w-5xl' }">
      <template #body>
        <div class="space-y-4">
          <div class="flex flex-wrap items-center gap-2">
            <UButton label="保存当前为版本" icon="i-lucide-save" size="sm" color="primary" variant="soft" :loading="versionSaving" :disabled="reviewBusy" @click="saveCurrentVersion" />
            <UButton label="生成 A/B 版本" icon="i-lucide-git-compare" size="sm" color="neutral" variant="soft" :disabled="reviewBusy" @click="abOpen = true" />
            <UButton label="刷新" icon="i-lucide-refresh-cw" size="sm" color="neutral" variant="ghost" :loading="versionsLoading" @click="loadVersions" />
          </div>

          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <UFormField label="对比 A">
              <USelect v-model="compareA" :items="versionOptions" class="w-full" @update:model-value="loadCompareSide('a')" />
            </UFormField>
            <UFormField label="对比 B">
              <USelect v-model="compareB" :items="versionOptions" class="w-full" @update:model-value="loadCompareSide('b')" />
            </UFormField>
          </div>

          <div v-if="compareLoading" class="app-caption">正在加载版本内容...</div>
          <template v-else-if="diffRows.length">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="app-section-title">差异 {{ diffRows.length }} 条</p>
              <div class="flex gap-1">
                <UButton label="全部采用 A" size="xs" color="neutral" variant="soft" @click="applyAllFromDiff('a')" />
                <UButton label="全部采用 B" size="xs" color="primary" variant="soft" @click="applyAllFromDiff('b')" />
              </div>
            </div>
            <div class="max-h-[52vh] space-y-2 overflow-y-auto pr-1">
              <div v-for="row in diffRows" :key="row.subtitleId" class="rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="min-w-0 truncate text-xs font-medium text-gray-500 dark:text-gray-400">#{{ row.subtitleId }} · {{ row.originalText }}</p>
                  <span class="app-pill" :class="row.status === 'added' ? 'app-pill-success' : row.status === 'removed' ? 'app-pill-danger' : 'app-pill-warning'">{{ diffStatusLabel(row.status) }}</span>
                </div>
                <div class="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                  <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-900/50">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[11px] font-semibold text-gray-500">A</span>
                      <UButton label="采用 A" size="xs" color="neutral" variant="ghost" @click="applyDiffRow(row, 'a')" />
                    </div>
                    <p class="mt-1 whitespace-pre-wrap text-xs leading-5">{{ row.aText || '（空）' }}</p>
                    <p class="app-meta mt-1">{{ row.aTime }}</p>
                  </div>
                  <div class="rounded-lg bg-primary-50/60 p-2 dark:bg-primary-950/20">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[11px] font-semibold text-primary-700 dark:text-primary-300">B</span>
                      <UButton label="采用 B" size="xs" color="primary" variant="ghost" @click="applyDiffRow(row, 'b')" />
                    </div>
                    <p class="mt-1 whitespace-pre-wrap text-xs leading-5">{{ row.bText || '（空）' }}</p>
                    <p class="app-meta mt-1">{{ row.bTime }}</p>
                  </div>
                </div>
              </div>
            </div>
          </template>
          <p v-else-if="compareA && compareB" class="app-caption">两个版本没有差异。</p>

          <div class="border-t border-gray-100 pt-3 dark:border-gray-800">
            <p class="app-section-title">版本列表</p>
            <div class="mt-2 max-h-60 space-y-2 overflow-y-auto">
              <div v-for="version in versions" :key="version.id" class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                <div class="min-w-0">
                  <p class="text-sm font-medium">v{{ version.versionNo }} · {{ version.label || version.kind }}</p>
                  <p class="app-meta">{{ formatDate(version.createdAt) }} · {{ version.model || '-' }} · {{ version.entryCount }} 条 · 修改 {{ version.editedCount }} 条</p>
                </div>
                <div class="flex gap-1">
                  <UButton label="设为 A" size="xs" color="neutral" variant="ghost" @click="compareA = version.id; loadCompareSide('a')" />
                  <UButton label="设为 B" size="xs" color="neutral" variant="ghost" @click="compareB = version.id; loadCompareSide('b')" />
                  <UButton label="回滚" size="xs" color="warning" variant="soft" :disabled="reviewBusy" @click="applyVersion(version)" />
                </div>
              </div>
              <p v-if="!versions.length" class="app-caption text-center">暂无版本</p>
            </div>
          </div>
        </div>
      </template>
    </USlideover>

    <UModal v-model:open="abOpen" title="生成 A/B 版本" description="用另一个模型生成对比版本，不覆盖当前工作区。">
      <template #body>
        <div class="space-y-3">
          <UFormField label="B 版本来源">
            <USelect v-model="abForm.source" :items="abSourceItems" class="w-full" />
          </UFormField>
          <UFormField label="模型">
            <UInput v-model="abForm.model" :placeholder="abForm.source === 'fallback' ? '留空使用备用模型' : '留空使用当前默认模型'" class="w-full" />
          </UFormField>
          <UFormField label="版本标签">
            <UInput v-model="abForm.label" placeholder="例如：GPT-5.6 对比" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="abOpen = false" />
          <UButton label="开始生成" color="primary" :loading="abStarting" :disabled="reviewBusy" @click="startAb" />
        </div>
      </template>
    </UModal>

    <ReviewGuideModal v-model:open="guideOpen" />

    <USlideover v-model:open="previewOpen" title="字幕预览" description="查看当前导出设置的预览。" :ui="{ content: 'w-full sm:max-w-2xl' }">
      <template #body>
        <div class="space-y-4">
          <div class="flex flex-wrap items-center gap-2">
            <USelect v-model="previewFormat" :items="previewFormatItems" class="w-28" aria-label="预览格式" />
            <USelect v-model="bilingualLayout" :items="bilingualLayoutItems" class="w-36" aria-label="双语布局" />
            <UButton label="刷新预览" size="xs" color="neutral" variant="soft" :loading="previewLoading" @click="loadPreview" />
          </div>
          <pre tabindex="0" aria-label="字幕预览内容" class="max-h-[65vh] overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-gray-950 p-4 text-xs leading-5 text-gray-100">{{ previewContent || '暂无预览内容' }}</pre>
        </div>
      </template>
    </USlideover>

    <USlideover v-model:open="styleDrawerOpen" title="字幕高级样式" description="分别调整原文与译文的字体、字号、颜色和描边；SRT 仅保留文本与换行。" :ui="{ content: 'w-full sm:max-w-3xl' }">
      <template #body>
        <SubtitleStyleEditor
          :model-value="exportSubtitleStyle"
          :output-mode="exportMode"
          :subtitle-format="exportFormat"
          :bilingual-layout="bilingualLayout"
          :preview-source="{ taskId }"
          @update:model-value="updateExportStyle"
        />
      </template>
    </USlideover>

    <USlideover v-model:open="proofreadDrawerOpen" title="AI 校对与术语学习" description="只给建议，不会自动修改字幕；结果会缓存。" :ui="{ content: 'w-full sm:max-w-xl' }">
      <template #body>
        <ReviewProofreadPanel
          class="h-[75vh]"
          :kind="proofreadKind"
          :state="proofreadStates[proofreadKind]"
          :glossary="(appConfig as any)?.glossary || {}"
          :issue-types="proofreadIssueTypes"
          :issue-count="proofreadIssueCount"
          :issue-filter="proofreadIssueFilter"
          :applying-terms="applyingTerms"
          :other-terms="proofreadKind === 'consistency' ? (proofreadStates.glossary.result?.terms || []) : []"
          @update:kind="switchProofreadKind"
          @generate="(refresh) => generateProofread(proofreadKind, refresh)"
          @focus-issue="focusIssue"
          @focus-subtitle="focusSubtitle"
          @filter-issues="filterProofreadIssues"
          @select-issues="selectProofreadIssues"
          @retranslate-issues="retranslateProofreadIssues"
          @apply-term="applyProofreadTerm"
          @apply-terms="applyProofreadTerms"
        />
      </template>
    </USlideover>
  </AppContainer>
</template>

<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { formatDateTime } from '~~/shared/time'
import { diffReviewEntries, type ReviewDiffRow } from '~~/shared/reviewDiff'
import { useReviewHistory } from '../../composables/useReviewHistory'

definePageMeta({ key: route => String(route.params.id || '') })
import {
  proofreadIssueLabel,
  reviewReasonLabel as reasonLabel
} from '~~/shared/reviewLabels'
import { createSubtitleStyle, getSubtitleStylePresetOptions, normalizeSubtitleStyle, normalizeSubtitleStylePreset } from '~~/shared/subtitleStyles'
import type { SubtitleOutputStyle } from '~~/types'
import SubtitleStyleEditor from '../../components/SubtitleStyleEditor.vue'
import {
  isReviewFinalDiffersFromTranslation,
  isReviewFinalSameAsSource,
  isReviewLatinHeavy,
  isReviewNeedsAttention,
  isReviewOverlong,
  isReviewSameAsSource,
  isReviewTranslationEmpty,
  matchesReviewSearch,
  type ReviewContentFilter
} from '~~/shared/reviewFilters'

const ReviewProofreadPanel = defineAsyncComponent(() => import('../../components/ReviewProofreadPanel.vue'))
const ReviewWaveform = defineAsyncComponent(() => import('../../components/ReviewWaveform.vue'))

useHead({
  title: '字幕核对 - SubX'
})

const route = useRoute()
const taskId = String(route.params.id)
const focusedSubtitleId = ref('')
const toast = useToast()
const { confirm } = useConfirm()
const { data: appConfig, refresh: refreshAppConfig } = await useAppConfigData()
const qualityThreshold = computed(() => Number(appConfig.value?.qualityScoreThreshold ?? 0.7))
const reviewLoading = ref(true)
const reviewError = ref('')
const skipLeaveConfirm = ref(false)
const saving = ref(false)
const exporting = ref(false)
const retranslating = ref(false)
const retranslatingSingleId = ref('')
const retranslateProgress = ref<{ completed: number, total: number } | null>(null)
const retranslateBusy = computed(() => retranslating.value || Boolean(retranslatingSingleId.value))
const reviewBusy = computed(() => saving.value || exporting.value || retranslateBusy.value)
let savePromise: Promise<void> | null = null
let reviewPollGeneration = 0
const clipUrl = ref('')
const clipEntryId = ref('')
const clipRangeText = ref('')
const audioEl = ref<HTMLAudioElement | null>(null)
type ProofreadKind = 'glossary' | 'consistency'
interface ProofreadState {
  result: any | null
  meta: any | null
  loading: boolean
  cacheLoading: boolean
}
const proofreadStates = reactive<Record<ProofreadKind, ProofreadState>>({
  glossary: { result: null, meta: null, loading: false, cacheLoading: false },
  consistency: { result: null, meta: null, loading: false, cacheLoading: false }
})
const proofreadKind = ref<ProofreadKind>('consistency')
const proofreadRevision = ref(0)
const timeZone = useTimeZone()
const versionsOpen = ref(false)
const versionsLoading = ref(false)
const versionSaving = ref(false)
const versions = ref<any[]>([])
const versionCache = ref<Record<number, any[]>>({})
const compareA = ref<string | number | null>(null)
const compareB = ref<string | number | null>(null)
const compareLoading = ref(false)
const compareEntriesA = ref<any[]>([])
const compareEntriesB = ref<any[]>([])
const abOpen = ref(false)
const abStarting = ref(false)
const abSourceItems = [
  { label: '当前 Provider + 其他模型', value: 'primary' },
  { label: '备用 Provider', value: 'fallback' }
]
const abForm = reactive({ source: 'primary' as 'primary' | 'fallback', model: '', label: '' })
const versionOptions = computed(() => [
  { label: '当前工作区', value: 'current' },
  ...versions.value.map(version => ({
    label: `v${version.versionNo} · ${version.label || version.kind} · ${formatDate(version.createdAt)}`,
    value: version.id
  }))
])
const currentCompareEntries = computed(() => entries.value.map(entry => ({
  subtitleId: entry.subtitleId,
  originalText: entry.originalText,
  translatedText: entry.translatedText,
  finalText: entry.finalText,
  startTime: entry.startTime,
  endTime: entry.endTime
})))
const diffRows = computed<ReviewDiffRow[]>(() => diffReviewEntries(compareEntriesA.value, compareEntriesB.value))
const proofreadIssueFilter = ref('all')
const proofreadDrawerOpen = ref(false)
const applyingTerms = ref(false)
const rightPanelTab = ref<'preview' | 'proofread'>('preview')
const filterPanelOpen = ref(false)
const exportSettingsOpen = ref(false)
const moreMenuOpen = ref(false)
const previewLoading = ref(false)
let previewRequestId = 0
let previewDebounceTimer: ReturnType<typeof setTimeout> | null = null
const previewContent = ref('')
const previewOpen = ref(false)
const previewFormat = ref<'srt' | 'ass' | 'vtt' | 'ttml'>('srt')
const bilingualLayout = ref<'translated_first' | 'original_first'>('translated_first')
const exportMode = ref<'translated' | 'bilingual' | 'original'>('translated')
const exportStyle = ref<string>('mono_clean')
const exportFormat = ref<'srt' | 'ass' | 'vtt' | 'ttml'>('srt')
const taskSubtitleStyle = ref<SubtitleOutputStyle | undefined>()
const styleDrawerOpen = ref(false)
const searchQuery = ref('')
const debouncedSearchQuery = ref('')
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null
watch(searchQuery, (value) => {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  searchDebounceTimer = setTimeout(() => { debouncedSearchQuery.value = value }, 150)
})
const statusFilter = ref('all')
const contentFilter = ref<ReviewContentFilter>('all')
const reasonFilter = ref('all')
const confidenceFilter = ref('all')
const qualityFilter = ref('all')
const guideOpen = ref(false)
const pageSize = ref(20)
const currentPage = ref(1)
const pageSizeItems = [
  { label: '20 条/页', value: 20 },
  { label: '50 条/页', value: 50 },
  { label: '100 条/页', value: 100 },
  { label: '200 条/页', value: 200 }
]
const summary = reactive({ total: 0, needsReview: 0, edited: 0 })
const entries = ref<any[]>([])
const reviewHistory = useReviewHistory(entries, { limit: 30 })
const taskMeta = reactive({ outputMode: 'translated', bilingualLayout: 'translated_first' as 'translated_first' | 'original_first' })
const lastClickedIndex = ref(-1)
const entrySnapshots = ref<Record<string, { translatedText: string, finalText: string, reviewStatus: string, edited: boolean, startTime: string, endTime: string }>>({})
const timeOffsetSeconds = ref(0)

function srtTimeToSeconds(value: string) {
  const match = String(value || '').match(/(\d+):(\d+):(\d+)[,.](\d+)/)
  if (!match) return 0
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000
}

function parseSrtTimeInput(value: string): number | null {
  const match = String(value || '').trim().match(/^(\d+):(\d{2}):(\d{2})[,.](\d{1,3})$/)
  if (!match) return null
  const minutes = Number(match[2])
  const seconds = Number(match[3])
  if (minutes > 59 || seconds > 59) return null
  const milliseconds = Number(String(match[4]).padEnd(3, '0').slice(0, 3))
  return Number(match[1]) * 3600 + minutes * 60 + seconds + milliseconds / 1000
}

function formatSecondsToSrtTime(value: number) {
  const totalMs = Math.max(0, Math.round(Number(value || 0) * 1000))
  const hours = Math.floor(totalMs / 3600000)
  const minutes = Math.floor((totalMs % 3600000) / 60000)
  const seconds = Math.floor((totalMs % 60000) / 1000)
  const milliseconds = totalMs % 1000
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(milliseconds).padStart(3, '0')}`
}

function playAt(seconds: number) {
  const start = Math.max(0, Number(seconds) || 0)
  const end = start + 15
  clipEntryId.value = '波形'
  clipRangeText.value = `${formatSecondsToSrtTime(start)} → ${formatSecondsToSrtTime(end)}`
  clipUrl.value = `/api/tasks/${taskId}/audio?start=${encodeURIComponent(start.toFixed(3))}&end=${encodeURIComponent(end.toFixed(3))}&t=${Date.now()}`
}

function applyWaveformTime(payload: { subtitleId: string, startTime: string, endTime: string }) {
  const entry = entries.value.find(item => String(item.subtitleId) === String(payload.subtitleId))
  if (!entry) return
  entry.startTime = payload.startTime
  entry.endTime = payload.endTime
  markEdited(entry)
}

function playClip(entry: any) {
  const start = srtTimeToSeconds(entry.startTime)
  const end = Math.max(start + 1, srtTimeToSeconds(entry.endTime))
  clipEntryId.value = String(entry.subtitleId)
  clipRangeText.value = `${entry.startTime} → ${entry.endTime}`
  clipUrl.value = `/api/tasks/${taskId}/audio?start=${encodeURIComponent(start.toFixed(3))}&end=${encodeURIComponent(end.toFixed(3))}&t=${Date.now()}`
}

function applyProofreadPayload(kind: ProofreadKind, payload: any) {
  const state = proofreadStates[kind]
  if (!payload || payload.available === false) {
    state.result = null
    state.meta = null
  } else {
    state.result = {
      terms: Array.isArray(payload.terms) ? payload.terms : [],
      issues: Array.isArray(payload.issues) ? payload.issues : []
    }
    state.meta = {
      cached: payload.cached === true,
      stale: payload.stale === true,
      cachedAt: payload.cachedAt || null,
      model: payload.model || '',
      entryCount: Number(payload.entryCount || 0),
      totalEntries: Number(payload.totalEntries || 0)
    }
  }
  if (kind === 'consistency') {
    proofreadRevision.value += 1
    if (!state.result?.issues?.length) proofreadIssueFilter.value = 'all'
  }
}

async function loadCachedProofread(kind: ProofreadKind, silent = false) {
  const state = proofreadStates[kind]
  if (state.cacheLoading || state.loading) return
  state.cacheLoading = true
  try {
    const res: any = await $fetch(`/api/tasks/${taskId}/proofread`, { query: { kind } })
    applyProofreadPayload(kind, res)
  } catch (e: any) {
    if (!silent) {
      toast.add({ title: '读取 AI 校对缓存失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
    }
  } finally {
    state.cacheLoading = false
  }
}

async function refreshProofreadCacheState() {
  if (!proofreadStates.consistency.result && !proofreadStates.consistency.meta) return
  await loadCachedProofread('consistency', true)
}

async function generateProofread(kind: ProofreadKind, refresh: boolean) {
  const state = proofreadStates[kind]
  if (state.loading) return
  const confirmed = await confirm({
    title: refresh ? '重新执行 AI 校对？' : '开始 AI 校对？',
    description: refresh
      ? '会再次调用当前翻译模型分析抽样字幕，并覆盖已有缓存建议。会产生新的 Token 费用，但不会修改当前字幕。'
      : '会调用当前翻译模型分析抽样字幕。结果会自动缓存，后续打开不会重复消耗 Token，也不会修改当前字幕。',
    confirmLabel: refresh ? '重新校对' : '开始校对',
    color: 'warning'
  })
  if (!confirmed) return
  state.loading = true
  try {
    const res: any = await $fetch(`/api/tasks/${taskId}/proofread`, {
      method: 'POST',
      body: { kind, refresh }
    })
    applyProofreadPayload(kind, res)
    toast.add({
      title: res?.cached ? '已使用缓存结果' : 'AI 校对完成',
      description: res?.cached ? '没有重复调用模型。' : '建议已缓存，重新进入页面不会重复消耗 Token。',
      color: 'success'
    })
  } catch (e: any) {
    toast.add({ title: 'AI 校对失败', description: e?.data?.message || e?.message || '无法完成校对', color: 'error' })
  } finally {
    state.loading = false
  }
}

function switchProofreadKind(kind: ProofreadKind) {
  proofreadKind.value = kind
  if (!proofreadStates[kind].result && !proofreadStates[kind].meta) {
    loadCachedProofread(kind, true)
  }
}

function switchRightPanel(tab: 'preview' | 'proofread') {
  rightPanelTab.value = tab
  if (tab === 'proofread' && !proofreadStates[proofreadKind.value].result && !proofreadStates[proofreadKind.value].meta) {
    loadCachedProofread(proofreadKind.value, true)
  }
}

function openProofread() {
  if (!proofreadStates[proofreadKind.value].result && !proofreadStates[proofreadKind.value].meta) {
    loadCachedProofread(proofreadKind.value, true)
  }
  const desktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches
  if (desktop) {
    rightPanelTab.value = 'proofread'
  } else {
    proofreadDrawerOpen.value = true
  }
}

function glossaryValue(source: string) {
  const glossary = (appConfig.value as any)?.glossary || {}
  const value = glossary[source]
  return typeof value === 'string' ? value : ''
}

function glossaryConflict(term: any) {
  const existing = glossaryValue(term?.source)
  if (!existing || existing === term?.target) return ''
  return existing
}

function glossaryHasTerm(term: any) {
  const existing = glossaryValue(term?.source)
  return Boolean(existing) && existing === term?.target
}

async function persistGlossaryTerms(terms: any[]) {
  const config: any = await $fetch('/api/config')
  const glossary = { ...(config.glossary || {}) }
  let saved = 0
  for (const term of terms) {
    if (!term?.source || !term?.target) continue
    glossary[term.source] = term.target
    saved += 1
  }
  if (!saved) return 0
  await $fetch('/api/config', { method: 'PUT', body: { glossary } })
  await refreshAppConfig()
  return saved
}

async function applyProofreadTerm(term: any) {
  if (!term?.source || !term?.target) return
  const conflict = glossaryConflict(term)
  if (conflict) {
    const confirmed = await confirm({
      title: '覆盖术语表条目？',
      description: `术语表中「${term.source}」当前是「${conflict}」，加入后会改为「${term.target}」。只影响后续新任务。`,
      confirmLabel: '覆盖并加入',
      color: 'warning'
    })
    if (!confirmed) return
  }
  applyingTerms.value = true
  try {
    const saved = await persistGlossaryTerms([term])
    toast.add({ title: '已加入术语表', description: saved ? `「${term.source}」→「${term.target}」已保存` : '没有可保存的术语', color: 'success' })
  } catch (e: any) {
    toast.add({ title: '保存失败', description: e?.data?.message || e?.message || '无法更新术语表', color: 'error' })
  } finally {
    applyingTerms.value = false
  }
}

function proofreadTermKey(term: any) {
  return `${String(term?.source || '')}\u0000${String(term?.target || '')}`
}

const currentProofreadTermsForApply = computed(() => {
  const terms = proofreadStates[proofreadKind.value].result?.terms || []
  if (proofreadKind.value !== 'consistency') return terms
  const glossaryTerms = proofreadStates.glossary.result?.terms || []
  if (!glossaryTerms.length) return terms
  const merged = new Map<string, any>()
  for (const term of [...glossaryTerms, ...terms]) {
    const key = proofreadTermKey(term)
    if (!merged.has(key)) merged.set(key, term)
  }
  return Array.from(merged.values())
})

async function applyProofreadTerms() {
  const terms = currentProofreadTermsForApply.value
  if (!terms.length) return

  let added = 0
  let overwritten = 0
  let existing = 0
  for (const term of terms) {
    const current = glossaryValue(term.source)
    if (!current) added += 1
    else if (current === term.target) existing += 1
    else overwritten += 1
  }
  const summary = [
    added ? `新增 ${added}` : '',
    overwritten ? `覆盖 ${overwritten}` : '',
    existing ? `已存在 ${existing}` : ''
  ].filter(Boolean).join('，')
  const mergedExtra = terms.length - (proofreadStates[proofreadKind.value].result?.terms?.length || 0)

  const confirmed = await confirm({
    title: `加入 ${terms.length} 个术语？`,
    description: `${mergedExtra > 0 ? `已合并术语提取建议中的 ${mergedExtra} 条术语。` : ''}将写入全局术语表：${summary || '无变化'}。术语表只影响后续新任务，不会修改当前字幕。`,
    confirmLabel: overwritten ? '覆盖并加入' : '加入术语表',
    color: overwritten ? 'warning' : 'primary'
  })
  if (!confirmed) return
  applyingTerms.value = true
  try {
    const saved = await persistGlossaryTerms(terms)
    toast.add({ title: '已加入术语表', description: `${summary || `${saved} 个术语`}；后续任务生效`, color: 'success' })
  } catch (e: any) {
    toast.add({ title: '保存失败', description: e?.data?.message || e?.message || '无法更新术语表', color: 'error' })
  } finally {
    applyingTerms.value = false
  }
}

async function focusSubtitle(subtitleId: string) {
  const id = String(subtitleId || '').trim()
  if (!id) return
  const index = entries.value.findIndex(entry => String(entry.subtitleId) === id)
  if (index < 0) {
    toast.add({ title: '未找到对应字幕', description: `AI 返回的 #${id} 不在当前任务中`, color: 'warning' })
    return
  }
  resetFilters()
  focusedSubtitleId.value = id
  currentPage.value = Math.floor(index / pageSize.value) + 1
  proofreadDrawerOpen.value = false
  await nextTick()
  const target = document.getElementById(`review-entry-${id}`)
  target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  target?.focus()
}

async function focusIssue(issue: any) {
  await focusSubtitle(String(issue?.subtitleId || ''))
}

function closeClip() {
  clipUrl.value = ''
  clipEntryId.value = ''
  clipRangeText.value = ''
}

const previewFormatItems = [
  { label: 'SRT', value: 'srt' },
  { label: 'ASS', value: 'ass' },
  { label: 'VTT', value: 'vtt' },
  { label: 'TTML', value: 'ttml' }
]

const exportModeItems = [
  { label: '仅译文', value: 'translated' },
  { label: '双语', value: 'bilingual' },
  { label: '仅原文', value: 'original' }
]

const exportStyleItems = computed(() => getSubtitleStylePresetOptions(exportMode.value))
const exportSubtitleStyle = computed<SubtitleOutputStyle>(() => {
  if (taskSubtitleStyle.value && taskSubtitleStyle.value.presetId === exportStyle.value) return taskSubtitleStyle.value
  return createSubtitleStyle(exportStyle.value, exportMode.value)
})

function updateExportStyle(value: SubtitleOutputStyle) {
  const normalized = normalizeSubtitleStyle(value, exportMode.value)
  taskSubtitleStyle.value = normalized
  exportStyle.value = normalized.presetId
  schedulePreview()
}

const exportFormatItems = [
  { label: 'SRT', value: 'srt' },
  { label: 'ASS', value: 'ass' },
  { label: 'VTT', value: 'vtt' },
  { label: 'TTML', value: 'ttml' }
]

const bilingualLayoutItems = [
  { label: '译文在上', value: 'translated_first' },
  { label: '原文在上', value: 'original_first' }
]

const confidenceFilterItems = [
  { label: '全部置信度', value: 'all' },
  { label: '低置信度 <60%', value: 'low' },
  { label: '无置信度', value: 'missing' }
]
const qualityFilterItems = computed(() => {
  const threshold = Math.round(qualityThreshold.value * 100)
  return [
    { label: '全部质量', value: 'all' },
    { label: `低质量 <${threshold}%`, value: 'low' },
    { label: `高质量 ≥${threshold}%`, value: 'high' },
    { label: '未校验', value: 'missing' }
  ]
})

const reviewStatuses = ['needs_review', 'fallback_original', 'missing']
const reasonFilterItems = computed(() => {
  const counts = reviewAnalytics.value.reasonCounts
  return [
    { label: '全部原因', value: 'all' },
    ...Array.from(counts.keys()).sort().map(reason => ({
      label: `${reasonLabel(reason)} (${counts.get(reason) || 0})`,
      value: reason
    }))
  ]
})

const proofreadIssueMap = computed(() => {
  const map = new Map<string, any[]>()
  const issues = proofreadStates.consistency.result?.issues || []
  for (const issue of issues) {
    const subtitleId = String(issue?.subtitleId || '').trim()
    if (!subtitleId) continue
    const list = map.get(subtitleId) || []
    list.push(issue)
    map.set(subtitleId, list)
  }
  return map
})

const proofreadIssueCount = computed(() => proofreadIssueMap.value.size)

const proofreadIssueTypes = computed(() => {
  const counts = new Map<string, number>()
  for (const issues of proofreadIssueMap.value.values()) {
    for (const issue of issues) {
      const type = String(issue?.type || 'other')
      counts.set(type, (counts.get(type) || 0) + 1)
    }
  }
  return Array.from(counts.entries())
    .map(([type, count]) => ({ type, count, label: proofreadIssueLabel(type) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'))
})

const proofreadIssueFilterItems = computed(() => [
  { label: `全部 AI 问题 (${proofreadIssueCount.value})`, value: 'all' },
  { label: '只看有 AI 问题的字幕', value: 'any' },
  ...proofreadIssueTypes.value.map(item => ({ label: `${item.label} (${item.count})`, value: item.type }))
])

function proofreadIssueList(entry: any) {
  return proofreadIssueMap.value.get(String(entry?.subtitleId)) || []
}

function toggleProofreadIssueFilter() {
  proofreadIssueFilter.value = proofreadIssueFilter.value === 'all' ? 'any' : 'all'
}

function filterProofreadIssues(type: string | null) {
  proofreadIssueFilter.value = type || 'any'
  const desktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches
  if (!desktop) proofreadDrawerOpen.value = false
}

async function selectProofreadIssues() {
  const issueIds = proofreadIssueMap.value
  let count = 0
  for (const entry of entries.value) {
    const hasIssue = issueIds.has(String(entry.subtitleId))
    entry.selected = hasIssue
    if (hasIssue) count += 1
  }
  proofreadIssueFilter.value = 'any'
  lastClickedIndex.value = -1
  const desktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches
  if (!desktop) proofreadDrawerOpen.value = false
  if (!count) {
    toast.add({ title: '没有可选择的 AI 问题字幕', color: 'warning' })
    return
  }
  toast.add({ title: `已选中 ${count} 条问题字幕`, description: '可继续使用上方「重译选中」或手动修改。', color: 'success' })
}

async function retranslateProofreadIssues() {
  if (retranslateBusy.value) return
  const ids = entries.value
    .filter(entry => proofreadIssueMap.value.has(String(entry.subtitleId)))
    .map(entry => String(entry.subtitleId))
  if (!ids.length) {
    toast.add({ title: '没有可重译的 AI 问题字幕', color: 'warning' })
    return
  }
  if (!(await confirmRetranslate(ids.length, 'AI 问题'))) return
  retranslating.value = true
  try {
    const idSet = new Set(ids)
    for (const entry of entries.value) {
      entry.selected = idSet.has(String(entry.subtitleId))
    }
    proofreadIssueFilter.value = 'any'
    const desktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches
    if (!desktop) proofreadDrawerOpen.value = false
    await ensureSavedBeforeRetranslate()
    await retranslateIds(ids)
  } catch (error: any) {
    if (!isCancelledPollError(error)) toast.add({ title: '问题字幕重译失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    retranslating.value = false
  }
}

interface ReviewEntryAnalysis {
  empty: boolean
  same: boolean
  finalSame: boolean
  finalDiffers: boolean
  latinHeavy: boolean
  overlong: boolean
  needsAttention: boolean
  dirty: boolean
  selected: boolean
  reasons: Set<string>
}

interface ReviewEntryContentAnalysis {
  originalText: unknown
  translatedText: unknown
  finalText: unknown
  reviewStatus: unknown
  qualityScore: unknown
  asrConfidence: unknown
  reasonsKey: string
  qualityThreshold: number
  empty: boolean
  same: boolean
  finalSame: boolean
  finalDiffers: boolean
  latinHeavy: boolean
  overlong: boolean
  needsAttention: boolean
  reasons: Set<string>
}

const reviewContentAnalysisCache = new WeakMap<object, ReviewEntryContentAnalysis>()

function reviewReasonsKey(entry: any) {
  const reasons = Array.isArray(entry?.reviewReasons) ? entry.reviewReasons : []
  return reasons.map(String).join('\u0000')
}

function analyzeReviewEntry(entry: any, quality: number): ReviewEntryContentAnalysis {
  const reasonsKey = reviewReasonsKey(entry)
  const cached = reviewContentAnalysisCache.get(entry)
  if (
    cached
    && cached.originalText === entry.originalText
    && cached.translatedText === entry.translatedText
    && cached.finalText === entry.finalText
    && cached.reviewStatus === entry.reviewStatus
    && cached.qualityScore === entry.qualityScore
    && cached.asrConfidence === entry.asrConfidence
    && cached.reasonsKey === reasonsKey
    && cached.qualityThreshold === quality
  ) {
    return cached
  }

  const reasons = new Set<string>((Array.isArray(entry?.reviewReasons) ? entry.reviewReasons : []).map((reason: any) => String(reason)))
  const next: ReviewEntryContentAnalysis = {
    originalText: entry.originalText,
    translatedText: entry.translatedText,
    finalText: entry.finalText,
    reviewStatus: entry.reviewStatus,
    qualityScore: entry.qualityScore,
    asrConfidence: entry.asrConfidence,
    reasonsKey,
    qualityThreshold: quality,
    empty: isReviewTranslationEmpty(entry),
    same: isReviewSameAsSource(entry),
    finalSame: isReviewFinalSameAsSource(entry),
    finalDiffers: isReviewFinalDiffersFromTranslation(entry),
    latinHeavy: isReviewLatinHeavy(entry),
    overlong: isReviewOverlong(entry),
    needsAttention: isReviewNeedsAttention(entry, quality),
    reasons
  }
  reviewContentAnalysisCache.set(entry, next)
  return next
}

const reviewAnalytics = computed(() => {
  const quality = qualityThreshold.value
  const stats = {
    all: 0,
    needs_review: 0,
    translated: 0,
    accepted_same: 0,
    fallback_original: 0,
    missing: 0,
    edited: 0,
    empty: 0,
    same: 0,
    untranslated: 0,
    finalSame: 0,
    finalDiffers: 0,
    latinHeavy: 0,
    overlong: 0,
    needsAttention: 0
  }
  const byId = new Map<string, ReviewEntryAnalysis>()
  const reasonCounts = new Map<string, number>()
  const dirtyEntries: any[] = []
  const selectedEntries: any[] = []

  for (const entry of entries.value) {
    stats.all += 1
    const status = String(entry.reviewStatus || '')
    if (reviewStatuses.includes(status)) stats.needs_review += 1
    if (status === 'translated') stats.translated += 1
    if (status === 'accepted_same') stats.accepted_same += 1
    if (status === 'fallback_original') stats.fallback_original += 1
    if (status === 'missing') stats.missing += 1
    if (entry.edited) stats.edited += 1

    const content = analyzeReviewEntry(entry, quality)
    const dirty = isEntryDirty(entry)
    const selected = !!entry.selected

    if (content.empty) stats.empty += 1
    if (content.same) stats.same += 1
    if (content.empty || content.same) stats.untranslated += 1
    if (content.finalSame) stats.finalSame += 1
    if (content.finalDiffers) stats.finalDiffers += 1
    if (content.latinHeavy) stats.latinHeavy += 1
    if (content.overlong) stats.overlong += 1
    if (content.needsAttention) stats.needsAttention += 1
    for (const reason of content.reasons) reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1)
    if (dirty) dirtyEntries.push(entry)
    if (selected) selectedEntries.push(entry)

    byId.set(String(entry.subtitleId), {
      empty: content.empty,
      same: content.same,
      finalSame: content.finalSame,
      finalDiffers: content.finalDiffers,
      latinHeavy: content.latinHeavy,
      overlong: content.overlong,
      needsAttention: content.needsAttention,
      dirty,
      selected,
      reasons: content.reasons
    })
  }

  return { stats, byId, reasonCounts, dirtyEntries, selectedEntries }
})

const filteredEntries = computed(() => {
  let list = entries.value

  if (debouncedSearchQuery.value.trim()) {
    list = list.filter(entry => matchesReviewSearch(entry, debouncedSearchQuery.value))
  }

  if (statusFilter.value === 'needs_review') {
    list = list.filter(entry => reviewStatuses.includes(entry.reviewStatus))
  } else if (statusFilter.value === 'translated') {
    list = list.filter(entry => entry.reviewStatus === 'translated')
  } else if (statusFilter.value === 'accepted_same') {
    list = list.filter(entry => entry.reviewStatus === 'accepted_same')
  } else if (statusFilter.value === 'fallback_original') {
    list = list.filter(entry => entry.reviewStatus === 'fallback_original')
  } else if (statusFilter.value === 'missing') {
    list = list.filter(entry => entry.reviewStatus === 'missing')
  } else if (statusFilter.value === 'edited') {
    list = list.filter(entry => entry.edited)
  } else if (statusFilter.value === 'dirty') {
    list = list.filter(entry => reviewAnalytics.value.byId.get(String(entry.subtitleId))?.dirty)
  } else if (statusFilter.value === 'selected') {
    list = list.filter(entry => reviewAnalytics.value.byId.get(String(entry.subtitleId))?.selected)
  }

  if (contentFilter.value !== 'all') {
    list = list.filter((entry) => {
      const analysis = reviewAnalytics.value.byId.get(String(entry.subtitleId))
      if (!analysis) return false
      switch (contentFilter.value) {
        case 'needs_attention': return analysis.needsAttention
        case 'untranslated': return analysis.empty || analysis.same
        case 'empty': return analysis.empty
        case 'same_as_source': return analysis.same
        case 'final_same_as_source': return analysis.finalSame
        case 'final_differs': return analysis.finalDiffers
        case 'latin_heavy': return analysis.latinHeavy
        case 'overlong': return analysis.overlong
        default: return true
      }
    })
  }

  if (proofreadIssueFilter.value !== 'all') {
    if (proofreadIssueFilter.value === 'any') {
      list = list.filter(entry => proofreadIssueMap.value.has(String(entry.subtitleId)))
    } else {
      list = list.filter(entry => proofreadIssueList(entry).some((issue: any) => String(issue.type) === proofreadIssueFilter.value))
    }
  }

  if (reasonFilter.value !== 'all') {
    list = list.filter(entry => reviewAnalytics.value.byId.get(String(entry.subtitleId))?.reasons.has(reasonFilter.value))
  }

  if (confidenceFilter.value === 'low') {
    list = list.filter(entry => entry.asrConfidence != null && Number(entry.asrConfidence) < 0.6)
  } else if (confidenceFilter.value === 'missing') {
    list = list.filter(entry => entry.asrConfidence == null)
  }

  if (qualityFilter.value === 'low') {
    list = list.filter(entry => entry.qualityScore != null && Number(entry.qualityScore) < qualityThreshold.value)
  } else if (qualityFilter.value === 'high') {
    list = list.filter(entry => entry.qualityScore != null && Number(entry.qualityScore) >= qualityThreshold.value)
  } else if (qualityFilter.value === 'missing') {
    list = list.filter(entry => entry.qualityScore == null)
  }

  return list
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredEntries.value.length / pageSize.value)))
const pagedEntries = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredEntries.value.slice(start, start + pageSize.value)
})

const selectedEntries = computed(() => reviewAnalytics.value.selectedEntries)
const dirtyEntries = computed(() => reviewAnalytics.value.dirtyEntries)
const dirtyCount = computed(() => dirtyEntries.value.length)

const reviewStats = computed(() => reviewAnalytics.value.stats)

const statusCounts = computed(() => ({
  all: reviewStats.value.all,
  needs_review: reviewStats.value.needs_review,
  translated: reviewStats.value.translated,
  accepted_same: reviewStats.value.accepted_same,
  fallback_original: reviewStats.value.fallback_original,
  missing: reviewStats.value.missing,
  edited: reviewStats.value.edited,
  dirty: dirtyEntries.value.length,
  selected: selectedEntries.value.length
}))

const statusFilterItems = computed(() => [
  { label: `全部状态 (${statusCounts.value.all})`, value: 'all' },
  { label: `待核对 (${statusCounts.value.needs_review})`, value: 'needs_review' },
  { label: `已翻译 (${statusCounts.value.translated})`, value: 'translated' },
  { label: `同文可接受 (${statusCounts.value.accepted_same})`, value: 'accepted_same' },
  { label: `已回退 (${statusCounts.value.fallback_original})`, value: 'fallback_original' },
  { label: `缺失 (${statusCounts.value.missing})`, value: 'missing' },
  { label: `已编辑 (${statusCounts.value.edited})`, value: 'edited' },
  { label: `待保存 (${statusCounts.value.dirty})`, value: 'dirty' },
  { label: `仅已选 (${statusCounts.value.selected})`, value: 'selected' }
])

const contentCounts = computed(() => ({
  empty: reviewStats.value.empty,
  same: reviewStats.value.same,
  untranslated: reviewStats.value.untranslated,
  finalSame: reviewStats.value.finalSame,
  finalDiffers: reviewStats.value.finalDiffers,
  latinHeavy: reviewStats.value.latinHeavy,
  overlong: reviewStats.value.overlong,
  needsAttention: reviewStats.value.needsAttention
}))

const contentFilterItems = computed(() => [
  { label: `全部内容 (${entries.value.length})`, value: 'all' },
  { label: `需要处理 (${contentCounts.value.needsAttention})`, value: 'needs_attention' },
  { label: `未翻译 / 同文 (${contentCounts.value.untranslated})`, value: 'untranslated' },
  { label: `译文为空 (${contentCounts.value.empty})`, value: 'empty' },
  { label: `译文与原文相同 (${contentCounts.value.same})`, value: 'same_as_source' },
  { label: `导出与原文相同 (${contentCounts.value.finalSame})`, value: 'final_same_as_source' },
  { label: `导出已调整 (${contentCounts.value.finalDiffers})`, value: 'final_differs' },
  { label: `译文偏原语言 (${contentCounts.value.latinHeavy})`, value: 'latin_heavy' },
  { label: `译文异常偏长 (${contentCounts.value.overlong})`, value: 'overlong' }
])

const advancedFilterCount = computed(() => [
  statusFilter.value !== 'all',
  contentFilter.value !== 'all',
  reasonFilter.value !== 'all',
  confidenceFilter.value !== 'all',
  qualityFilter.value !== 'all',
  proofreadIssueFilter.value !== 'all'
].filter(Boolean).length)

const hasActiveFilters = computed(() => Boolean(
  searchQuery.value.trim()
  || advancedFilterCount.value > 0
))

const activeFilterCount = computed(() => (searchQuery.value.trim() ? 1 : 0) + advancedFilterCount.value)

function makeSnapshot(entry: any) {
  return {
    translatedText: String(entry.translatedText || ''),
    finalText: String(entry.finalText || ''),
    reviewStatus: String(entry.reviewStatus || ''),
    edited: !!entry.edited,
    startTime: String(entry.startTime || ''),
    endTime: String(entry.endTime || '')
  }
}

function rebuildSnapshots(list: any[]) {
  entrySnapshots.value = Object.fromEntries(
    list.map(entry => [String(entry.subtitleId), makeSnapshot(entry)])
  )
}

function isEntryDirty(entry: any) {
  const snapshot = entrySnapshots.value[String(entry.subtitleId)]
  if (!snapshot) return true
  return snapshot.translatedText !== String(entry.translatedText || '')
    || snapshot.finalText !== String(entry.finalText || '')
    || snapshot.reviewStatus !== String(entry.reviewStatus || '')
    || snapshot.edited !== !!entry.edited
    || snapshot.startTime !== String(entry.startTime || '')
    || snapshot.endTime !== String(entry.endTime || '')
}

async function confirmLeaveIfDirty() {
  if (dirtyCount.value <= 0) return true
  return await confirm({
    title: '离开字幕核对？',
    description: '当前有未保存修改，离开后会丢失本次编辑。',
    confirmLabel: '放弃修改并离开',
    color: 'warning'
  })
}

function handleBeforeUnload(event: BeforeUnloadEvent) {
  if (dirtyCount.value <= 0) return
  event.preventDefault()
  event.returnValue = ''
}

function markEdited(entry: any) {
  entry.edited = true
  entry.reviewStatus = 'edited'
}

function updateFinalText(entry: any, value: string) {
  entry.finalText = value
  markEdited(entry)
}

function updateEntryTime(entry: any, startTime: string, endTime: string) {
  const start = parseSrtTimeInput(startTime)
  const end = parseSrtTimeInput(endTime)
  if (start == null || end == null) {
    toast.add({ title: '时间格式无效', description: '请使用 HH:MM:SS,mmm 或 HH:MM:SS.mmm 格式。', color: 'error' })
    return
  }
  if (end <= start) {
    toast.add({ title: '时间范围无效', description: '结束时间必须晚于开始时间。', color: 'error' })
    return
  }
  entry.startTime = startTime
  entry.endTime = endTime
  markEdited(entry)
}

function applyTimeOffset(offset: number) {
  const numericOffset = Number(offset)
  if (!Number.isFinite(numericOffset) || numericOffset === 0) {
    toast.add({ title: '请输入有效偏移', description: '偏移量需为非 0 数字，可使用负数向前移动。', color: 'warning' })
    return
  }
  if (!entries.value.length) {
    toast.add({ title: '没有可调整的字幕', color: 'warning' })
    return
  }

  const changes = entries.value.map((entry) => {
    const start = srtTimeToSeconds(entry.startTime)
    const end = srtTimeToSeconds(entry.endTime)
    return {
      entry,
      start: start + numericOffset,
      end: end + numericOffset
    }
  })

  if (changes.some(item => item.start < 0 || item.end <= item.start)) {
    toast.add({ title: '偏移后时间无效', description: '存在开始时间小于 0 或结束时间不晚于开始时间的字幕，未做修改。', color: 'error' })
    return
  }

  for (const item of changes) {
    item.entry.startTime = formatSecondsToSrtTime(item.start)
    item.entry.endTime = formatSecondsToSrtTime(item.end)
    markEdited(item.entry)
  }
  toast.add({
    title: `已偏移 ${changes.length} 条字幕`,
    description: `全部时间${numericOffset > 0 ? '后移' : '前移'} ${Math.abs(numericOffset).toFixed(1)} 秒，记得保存。`,
    color: 'success'
  })
}

function useOriginal(entry: any) {
  entry.finalText = entry.originalText
  entry.edited = true
  entry.reviewStatus = 'edited'
}

function restoreTranslated(entry: any) {
  entry.finalText = entry.translatedText ?? entry.originalText
  entry.edited = true
  entry.reviewStatus = reviewStatuses.includes(entry.reviewStatus) ? entry.reviewStatus : 'edited'
}

function selectVisible() {
  for (const entry of filteredEntries.value) {
    entry.selected = true
  }
}

function selectNeedsReview() {
  for (const entry of entries.value) {
    entry.selected = reviewStatuses.includes(entry.reviewStatus)
  }
}

function invertVisibleSelection() {
  for (const entry of filteredEntries.value) {
    entry.selected = !entry.selected
  }
  lastClickedIndex.value = -1
}

function clearSelection() {
  for (const entry of entries.value) {
    entry.selected = false
  }
  lastClickedIndex.value = -1
}

function resetAdvancedFilters() {
  statusFilter.value = 'all'
  contentFilter.value = 'all'
  reasonFilter.value = 'all'
  confidenceFilter.value = 'all'
  qualityFilter.value = 'all'
  proofreadIssueFilter.value = 'all'
  currentPage.value = 1
}

function applyFilterPreset(preset: 'needs_attention' | 'untranslated' | 'low_quality' | 'low_confidence' | 'dirty') {
  clearSearch()
  resetAdvancedFilters()

  if (preset === 'needs_attention' || preset === 'untranslated') {
    contentFilter.value = preset
  } else if (preset === 'low_quality') {
    qualityFilter.value = 'low'
  } else if (preset === 'low_confidence') {
    confidenceFilter.value = 'low'
  } else if (preset === 'dirty') {
    statusFilter.value = 'dirty'
  }

  currentPage.value = 1
}

function toggleFilterPreset(preset: 'needs_attention' | 'untranslated' | 'low_quality' | 'low_confidence' | 'dirty') {
  const active = (preset === 'needs_attention' || preset === 'untranslated')
    ? contentFilter.value === preset
    : preset === 'low_quality'
      ? qualityFilter.value === 'low'
      : preset === 'low_confidence'
        ? confidenceFilter.value === 'low'
        : statusFilter.value === 'dirty'
  if (active) {
    if (preset === 'needs_attention' || preset === 'untranslated') contentFilter.value = 'all'
    else if (preset === 'low_quality') qualityFilter.value = 'all'
    else if (preset === 'low_confidence') confidenceFilter.value = 'all'
    else if (preset === 'dirty') statusFilter.value = 'all'
    currentPage.value = 1
    return
  }
  applyFilterPreset(preset)
}

function onCheckboxClick(entry: any, event: MouseEvent) {
  const idx = entries.value.indexOf(entry)
  if (idx < 0) return

  const anchor = lastClickedIndex.value
  if (event.shiftKey && anchor >= 0) {
    const start = Math.min(anchor, idx)
    const end = Math.max(anchor, idx)
    for (let i = start; i <= end; i++) {
      entries.value[i].selected = true
    }
    return
  }

  entry.selected = !entry.selected
  lastClickedIndex.value = idx
}

async function applyBulkOriginal() {
  const selected = selectedEntries.value
  if (!selected.length) {
    toast.add({ title: '请先选择条目', description: '可以先筛选，再点「全选筛选结果」。', color: 'warning' })
    return
  }
  const confirmed = await confirm({
    title: `将 ${selected.length} 条设为原文？`,
    description: '只会修改这些条目的「最终导出」列，不会改变「当前译文」。保存或导出后才会写入字幕文件。',
    confirmLabel: '设为原文',
    color: 'warning'
  })
  if (!confirmed) return
  for (const entry of selected) {
    useOriginal(entry)
  }
  toast.add({ title: `已将 ${selected.length} 条设为原文`, description: '还需要保存或导出才会生效。', color: 'success' })
}

function moveUp(entry: any) {
  const idx = entries.value.indexOf(entry)
  if (idx <= 0) return
  const prev = entries.value[idx - 1]
  entries.value.splice(idx - 1, 2, entries.value[idx], prev)
  markEdited(entry)
  markEdited(prev)
  lastClickedIndex.value = -1
}

function moveDown(entry: any) {
  const idx = entries.value.indexOf(entry)
  if (idx < 0 || idx >= entries.value.length - 1) return
  const next = entries.value[idx + 1]
  entries.value.splice(idx, 2, entries.value[idx + 1], entries.value[idx])
  markEdited(entry)
  markEdited(next)
  lastClickedIndex.value = -1
}

function moveSelectedUp() {
  const selectedSet = new Set(selectedEntries.value)
  if (!selectedSet.size) return
  for (let index = 1; index < entries.value.length; index++) {
    const current = entries.value[index]
    const previous = entries.value[index - 1]
    if (!current || !previous) continue
    if (selectedSet.has(current) && !selectedSet.has(previous)) {
      entries.value[index - 1] = current
      entries.value[index] = previous
      markEdited(current)
      markEdited(previous)
    }
  }
  lastClickedIndex.value = -1
}

function moveSelectedDown() {
  const selectedSet = new Set(selectedEntries.value)
  if (!selectedSet.size) return
  for (let index = entries.value.length - 2; index >= 0; index--) {
    const current = entries.value[index]
    const next = entries.value[index + 1]
    if (!current || !next) continue
    if (selectedSet.has(current) && !selectedSet.has(next)) {
      entries.value[index] = next
      entries.value[index + 1] = current
      markEdited(current)
      markEdited(next)
    }
  }
  lastClickedIndex.value = -1
}

function moveSelectedToEdge(edge: 'top' | 'bottom') {
  const selectedSet = new Set(selectedEntries.value)
  if (!selectedSet.size) return
  const rest = entries.value.filter(entry => !selectedSet.has(entry))
  const ordered = edge === 'top'
    ? [...entries.value.filter(entry => selectedSet.has(entry)), ...rest]
    : [...rest, ...entries.value.filter(entry => selectedSet.has(entry))]
  if (ordered.every((entry, index) => entry === entries.value[index])) return
  entries.value = ordered
  for (const entry of selectedSet) markEdited(entry)
  lastClickedIndex.value = -1
}

function shiftTranslation(entry: any, direction: number) {
  const idx = entries.value.indexOf(entry)
  const targetIdx = idx + direction
  if (targetIdx < 0 || targetIdx >= entries.value.length) return
  const target = entries.value[targetIdx]
  const tmp = entry.translatedText
  entry.translatedText = target.translatedText || ''
  target.translatedText = tmp || ''
  markEdited(entry)
  markEdited(target)
}

function shiftFinal(entry: any, direction: number) {
  const idx = entries.value.indexOf(entry)
  const targetIdx = idx + direction
  if (targetIdx < 0 || targetIdx >= entries.value.length) return
  const target = entries.value[targetIdx]
  const tmp = entry.finalText
  entry.finalText = target.finalText || ''
  target.finalText = tmp || ''
  markEdited(entry)
  markEdited(target)
}

function shiftAllCol(field: 'translatedText' | 'finalText', direction: number) {
  const visibleIds = new Set(filteredEntries.value.map(e => e.subtitleId))
  for (const e of entries.value) {
    if (e.selected && !visibleIds.has(e.subtitleId)) e.selected = false
  }
  const firstIdx = entries.value.findIndex(e => e.selected)
  if (firstIdx < 0) { toast.add({ title: '请先选择起始条目', color: 'warning' }); return }

  const label = field === 'translatedText' ? '译文' : '导出'

  if (direction === 1) {
    for (let i = entries.value.length - 1; i >= firstIdx; i--) {
      if (i > firstIdx) {
        entries.value[i][field] = entries.value[i - 1][field] || ''
      } else {
        entries.value[i][field] = ''
      }
      markEdited(entries.value[i])
    }
  } else {
    const startIdx = firstIdx > 0 ? firstIdx - 1 : firstIdx
    if (startIdx < firstIdx) markEdited(entries.value[startIdx])
    for (let i = startIdx; i < entries.value.length; i++) {
      if (i < entries.value.length - 1) {
        entries.value[i][field] = entries.value[i + 1][field] || ''
      } else {
        entries.value[i][field] = ''
      }
      markEdited(entries.value[i])
    }
  }
  toast.add({ title: `${label}已整体${direction === 1 ? '下' : '上'}移`, color: 'success' })
}

function batchShiftCol(field: 'translatedText' | 'finalText', direction: -1 | 1) {
  const sel = selectedEntries.value
  if (sel.length < 2) { toast.add({ title: '请选择至少 2 条', color: 'warning' }); return }
  if (direction === -1) {
    for (let i = 0; i < sel.length - 1; i++) {
      sel[i][field] = sel[i + 1][field] || ''
      markEdited(sel[i])
    }
    sel[sel.length - 1][field] = ''
    markEdited(sel[sel.length - 1])
  } else {
    for (let i = sel.length - 1; i > 0; i--) {
      sel[i][field] = sel[i - 1][field] || ''
      markEdited(sel[i])
    }
    sel[0][field] = ''
    markEdited(sel[0])
  }
  toast.add({ title: `已平移 ${sel.length} 条`, color: 'success' })
}

function batchRestoreTranslated() {
  const sel = selectedEntries.value
  if (!sel.length) { toast.add({ title: '请先选择条目', color: 'warning' }); return }
  for (const entry of sel) {
    restoreTranslated(entry)
  }
  toast.add({ title: `已恢复 ${sel.length} 条译文`, color: 'success' })
}

async function loadReview() {
  reviewLoading.value = true
  reviewError.value = ''
  try {
    const res: any = await $fetch(`/api/tasks/${taskId}/review`)
    summary.total = res.summary.total
    summary.needsReview = res.summary.needsReview
    summary.edited = res.summary.edited
    taskMeta.outputMode = res.task?.outputMode || 'translated'
    taskMeta.bilingualLayout = res.task?.bilingualLayout || 'translated_first'
    skipLayoutWatch = true
    bilingualLayout.value = taskMeta.bilingualLayout
    await nextTick()
    skipLayoutWatch = false
    exportMode.value = taskMeta.outputMode as any
    taskSubtitleStyle.value = res.task?.subtitleStyle || undefined
    exportStyle.value = normalizeSubtitleStylePreset(res.task?.subtitleStylePreset || res.task?.subtitleStyle?.presetId || 'bilingual_simple', exportMode.value)
    exportFormat.value = ['ass', 'vtt', 'ttml'].includes(String(res.task?.subtitleFormat)) ? res.task.subtitleFormat : 'srt'
    entries.value = res.entries || []
    reviewHistory.reset()
    lastClickedIndex.value = -1
    rebuildSnapshots(res.entries || [])

    const focusId = String(route.query.focus || '')
    if (focusId) {
      const focusIndex = entries.value.findIndex(entry => String(entry.subtitleId) === focusId)
      if (focusIndex >= 0) currentPage.value = Math.floor(focusIndex / pageSize.value) + 1
      focusedSubtitleId.value = focusId
      await nextTick()
      const target = document.getElementById(`review-entry-${focusId}`)
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  } catch (error: any) {
    reviewError.value = error?.data?.message || error?.message || '无法加载核对数据'
    throw error
  } finally {
    reviewLoading.value = false
  }
}

async function retryLoadReview() {
  try {
    await loadReview()
    await loadPreview()
  } catch {
    // loadReview 已记录错误状态
  }
}

function openPreview() {
  const desktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches
  if (desktop) {
    rightPanelTab.value = 'preview'
    return
  }
  previewOpen.value = true
  loadPreview()
}

function clearSearch() {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  searchDebounceTimer = null
  searchQuery.value = ''
  debouncedSearchQuery.value = ''
}

function resetFilters() {
  clearSearch()
  resetAdvancedFilters()
}

async function loadPreview() {
  if (previewDebounceTimer) {
    clearTimeout(previewDebounceTimer)
    previewDebounceTimer = null
  }
  const requestId = ++previewRequestId
  previewLoading.value = true
  try {
    const res: any = await $fetch(`/api/tasks/${taskId}/review-preview`, { query: { format: previewFormat.value, bilingualLayout: bilingualLayout.value, outputMode: exportMode.value, subtitleStylePreset: exportStyle.value, subtitleStyle: JSON.stringify(exportSubtitleStyle.value) } })
    if (requestId === previewRequestId) previewContent.value = res.content || ''
  } catch (error: any) {
    if (requestId === previewRequestId) {
      toast.add({ title: '预览生成失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
    }
  } finally {
    if (requestId === previewRequestId) previewLoading.value = false
  }
}

function schedulePreview() {
  if (previewDebounceTimer) clearTimeout(previewDebounceTimer)
  previewDebounceTimer = setTimeout(() => {
    previewDebounceTimer = null
    void loadPreview()
  }, 120)
}

function saveChanges(showToast = true, internal = false): Promise<void> {
  if (savePromise) return savePromise
  if (!internal && reviewBusy.value) {
    if (showToast) toast.add({ title: '操作进行中', description: '请等待当前操作完成后再保存修改。', color: 'warning' })
    return Promise.resolve()
  }
  const changedEntries = dirtyEntries.value.map((entry) => ({
    subtitleId: entry.subtitleId,
    translatedText: entry.translatedText,
    finalText: entry.finalText,
    reviewStatus: entry.reviewStatus,
    startTime: entry.startTime,
    endTime: entry.endTime,
    sortOrder: entries.value.indexOf(entry),
    edited: entry.edited
  }))

  if (!changedEntries.length) {
    if (showToast) toast.add({ title: '当前没有需要保存的修改', description: '编辑「最终导出」或勾选条目后才会产生待保存内容。', color: 'neutral' })
    return Promise.resolve()
  }

  const pending = (async () => {
    saving.value = true
    try {
      await $fetch(`/api/tasks/${taskId}/review`, {
        method: 'PATCH',
        body: { entries: changedEntries, bilingualLayout: bilingualLayout.value }
      })
      for (const entry of changedEntries) {
        entrySnapshots.value[String(entry.subtitleId)] = {
          translatedText: entry.translatedText,
          finalText: entry.finalText,
          reviewStatus: entry.reviewStatus,
          edited: entry.edited,
          startTime: entry.startTime,
          endTime: entry.endTime
        }
      }
      if (showToast) toast.add({ title: `已保存 ${changedEntries.length} 条修改`, description: '尚未生成字幕文件；需要时再点「导出结果」。', color: 'success' })
      await Promise.all([loadPreview(), refreshProofreadCacheState()])
    } catch (error: any) {
      toast.add({ title: '保存失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
      throw error
    } finally {
      saving.value = false
      savePromise = null
    }
  })()
  savePromise = pending
  return pending
}

async function waitForSavingToFinish() {
  while (savePromise) {
    const pending = savePromise
    try { await pending } catch { /* saveChanges already reported the error */ }
    if (savePromise === pending) break
  }
}

async function ensureAllSaved(action: string): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await waitForSavingToFinish()
    if (dirtyCount.value <= 0) return true
    try {
      await saveChanges(false, true)
    } catch {
      await waitForSavingToFinish()
    }
  }
  await waitForSavingToFinish()
  if (dirtyCount.value <= 0) return true
  toast.add({ title: '修改尚未保存', description: `${action}已取消，请先完成保存。`, color: 'warning' })
  return false
}

async function ensureSavedBeforeRetranslate() {
  if (!(await ensureAllSaved('重译'))) {
    throw new Error('当前修改尚未保存完成，已取消重译')
  }
}

async function confirmOriginalTranslation(action: string) {
  if (taskMeta.outputMode !== 'original') return true
  return await confirm({
    title: '仅原文字幕任务',
    description: `${action}会调用翻译模型并写入当前核对数据。`,
    confirmLabel: '继续',
    color: 'warning'
  })
}

async function confirmRetranslate(count: number, scope: string) {
  return await confirm({
    title: `重译${scope} ${count} 条字幕？`,
    description: '会调用当前翻译模型，覆盖这些条目的「当前译文」和「最终导出」，并清除旧质量评分。手动修改会被覆盖，长片批量重译可能产生较多模型费用。',
    confirmLabel: '开始重译',
    color: 'warning'
  })
}

function pollCancelledError() {
  const error: any = new Error('页面已关闭，后台任务会继续执行')
  error.cancelled = true
  return error
}

function isCancelledPollError(error: any) {
  return error?.cancelled === true
}

async function waitForReviewJob(jobId: string) {
  const generation = reviewPollGeneration
  for (let attempt = 0; attempt < 1800; attempt++) {
    if (generation !== reviewPollGeneration) throw pollCancelledError()
    const response: any = await $fetch(`/api/review-jobs/${jobId}`)
    if (generation !== reviewPollGeneration) throw pollCancelledError()
    const job = response?.job
    if (!job) throw new Error('重译任务不存在')
    retranslateProgress.value = { completed: Number(job.completed || 0), total: Number(job.total || 0) }
    if (job.status === 'done' || job.status === 'partial') return job
    if (job.status === 'error') throw new Error(job.error || '重译任务失败')
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error('重译任务等待超时，后台可能仍在执行，请稍后刷新核对页')
}

async function fetchRecentReviewJobs(): Promise<any[]> {
  const response: any = await $fetch('/api/review-jobs/latest', { query: { taskId, all: '1' } })
  return Array.isArray(response?.jobs) ? response.jobs : (response?.job ? [response.job] : [])
}

async function ensureNoActiveReviewJob(action: string): Promise<boolean> {
  try {
    const jobs = await fetchRecentReviewJobs()
    const active = jobs.find(job => ['queued', 'running'].includes(String(job.status)))
    if (!active) return true
    toast.add({ title: '重译任务进行中', description: `请等待当前重译完成后再${action}。`, color: 'warning' })
    return false
  } catch {
    return true
  }
}

async function refreshEntriesAfterRetranslate(affectedIds: string[]) {
  const idSet = new Set(affectedIds.map(id => String(id)).filter(Boolean))
  const response: any = await $fetch(`/api/tasks/${taskId}/review`)
  summary.total = response.summary.total
  summary.needsReview = response.summary.needsReview
  summary.edited = response.summary.edited
  if (!idSet.size) return
  const freshById = new Map<string, any>(
    (response.entries || []).map((entry: any) => [String(entry.subtitleId), entry])
  )
  for (const entry of entries.value) {
    const subtitleId = String(entry.subtitleId)
    if (!idSet.has(subtitleId)) continue
    if (isEntryDirty(entry)) continue
    const fresh = freshById.get(subtitleId)
    if (!fresh) continue
    const selected = entry.selected
    Object.assign(entry, fresh)
    entry.selected = selected
    entrySnapshots.value[subtitleId] = makeSnapshot(fresh)
  }
}

// 后端会把同一任务的请求合并到排队中的 job，并可能返回一个包含更多 ID 的
// 既有 job；因此等待结束后要同时刷新本次请求的 ID 和 job 结果里的 ID。
async function retranslateIds(subtitleIds: string[]) {
  if (!subtitleIds.length) return
  const requestedCount = new Set(subtitleIds.map(id => String(id))).size
  retranslateProgress.value = { completed: 0, total: 0 }
  try {
    const response: any = await $fetch(`/api/tasks/${taskId}/review-retranslate`, {
      method: 'POST',
      body: { subtitleIds }
    })
    const job = response?.job
    if (!job?.id) throw new Error('未能创建后台重译任务')
    const acceptedCount = Number(job.total || 0) || requestedCount
    const merged = acceptedCount !== requestedCount
    toast.add({
      title: '重译任务已进入后台',
      description: merged
        ? `已合并/排队，共 ${acceptedCount} 条字幕正在重译（本次提交 ${requestedCount} 条），离开页面也会继续执行。`
        : `${acceptedCount} 条字幕正在重译，离开页面也会继续执行。`,
      color: 'info'
    })
    const completedJob: any = await waitForReviewJob(job.id)
    const resultEntries = Array.isArray(completedJob?.result?.entries) ? completedJob.result.entries : []
    const affectedIds = new Set<string>(subtitleIds.map(id => String(id)).filter(Boolean))
    for (const entry of resultEntries) {
      const id = String(entry?.subtitleId || '')
      if (id) affectedIds.add(id)
    }
    await Promise.all([refreshEntriesAfterRetranslate(Array.from(affectedIds)), loadPreview(), refreshProofreadCacheState()])
    const processed = Number(completedJob?.result?.updated || 0) || resultEntries.filter((entry: any) => !entry?.failed).length
    const missingCount = Array.isArray(completedJob?.result?.missing) ? completedJob.result.missing.length : 0
    const failedCount = Array.isArray(completedJob?.result?.failed) ? completedJob.result.failed.length : 0
    toast.add({
      title: processed ? `已重译 ${processed} 条字幕` : '重译任务已完成',
      description: failedCount
        ? `有 ${failedCount} 条模型未能成功翻译，已保留旧译文；${missingCount ? `另有 ${missingCount} 条字幕已不存在。` : '请稍后重试这些条目。'}`
        : missingCount
          ? `有 ${missingCount} 条字幕已不存在，已跳过；其余译文和最终导出已更新。`
          : '当前译文和最终导出已更新，可继续校对或导出。',
      color: failedCount ? 'warning' : (processed ? 'success' : 'warning')
    })
  } finally {
    retranslateProgress.value = null
  }
}

// 选中/筛选都基于完整 entries 集合，不受当前分页影响。
async function retranslateSelected() {
  if (retranslateBusy.value) return
  const ids = selectedEntries.value.map(entry => String(entry.subtitleId))
  if (!ids.length) {
    toast.add({ title: '请先选择要重译的字幕', description: '可以勾选单条，或先筛选再点「全选筛选结果」。', color: 'warning' })
    return
  }
  if (!(await confirmRetranslate(ids.length, '选中的'))) return
  retranslating.value = true
  try {
    await ensureSavedBeforeRetranslate()
    await retranslateIds(ids)
  } catch (error: any) {
    if (!isCancelledPollError(error)) toast.add({ title: '批量重译失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    retranslating.value = false
  }
}

async function retranslateFiltered() {
  if (retranslateBusy.value) return
  const ids = filteredEntries.value.map(entry => String(entry.subtitleId))
  if (!ids.length) {
    toast.add({ title: '当前筛选没有字幕', description: '请先调整筛选条件，再重译筛选结果。', color: 'warning' })
    return
  }
  if (!(await confirmRetranslate(ids.length, '当前筛选的'))) return
  retranslating.value = true
  try {
    await ensureSavedBeforeRetranslate()
    await retranslateIds(ids)
  } catch (error: any) {
    if (!isCancelledPollError(error)) toast.add({ title: '筛选结果重译失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    retranslating.value = false
  }
}

async function retranslateSingle(entry: any) {
  if (retranslateBusy.value) return
  if (!(await confirmOriginalTranslation('单条重译'))) return
  // 单条重译只提交当前 subtitleId；用独立标记避免误显示批量加载状态。
  retranslatingSingleId.value = String(entry.subtitleId)
  try {
    await ensureSavedBeforeRetranslate()
    await retranslateIds([String(entry.subtitleId)])
  } catch (error: any) {
    if (!isCancelledPollError(error)) toast.add({ title: '单条重译失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    retranslatingSingleId.value = ''
  }
}

async function exportReviewed() {
  if (reviewBusy.value) {
    toast.add({ title: '操作进行中', description: '请等待当前保存、导出或重译完成后再导出。', color: 'warning' })
    return
  }
  exporting.value = true
  try {
    if (!(await ensureAllSaved('导出'))) return
    const result: any = await $fetch(`/api/tasks/${taskId}/review-export`, {
      method: 'POST',
      body: { outputMode: exportMode.value, subtitleStylePreset: exportStyle.value, subtitleStyle: exportSubtitleStyle.value, subtitleFormat: exportFormat.value, bilingualLayout: bilingualLayout.value }
    })
    toast.add({
      title: '已保存并导出最终字幕',
      description: result?.backupPath ? '字幕文件已生成；原同名文件已自动备份。' : '字幕文件已生成，任务将标记为完成。',
      color: 'success'
    })
    await navigateTo(`/task/${taskId}`)
  } catch (error: any) {
    toast.add({ title: '导出失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    exporting.value = false
  }
}

async function discardReview() {
  if (reviewBusy.value) {
    toast.add({ title: '操作进行中', description: '请等待当前操作完成后再放弃成果。', color: 'warning' })
    return
  }
  const confirmed = await confirm({
    title: '放弃本次翻译成果？',
    description: dirtyCount.value > 0
      ? `当前有 ${dirtyCount.value} 条未保存修改也会一并丢弃。任务会被标记为失败，此操作不可撤销。`
      : '任务会被标记为失败，本次翻译结果将作废，此操作不可撤销。',
    confirmLabel: '放弃成果',
    color: 'error'
  })
  if (!confirmed) return
  try {
    await $fetch(`/api/tasks/${taskId}/review-discard`, { method: 'POST' })
    skipLeaveConfirm.value = true
    toast.add({ title: '已放弃本次翻译成果', description: '任务已标记为失败，可在翻译历史中重新翻译。', color: 'warning' })
    await navigateTo(`/history`)
  } catch (error: any) {
    toast.add({ title: '操作失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  }
}

watch(reasonFilterItems, (items) => {
  if (!items.some(item => item.value === reasonFilter.value)) {
    reasonFilter.value = 'all'
  }
})

watch([searchQuery, statusFilter, contentFilter, reasonFilter, confidenceFilter, qualityFilter, proofreadIssueFilter], () => {
  currentPage.value = 1
})

watch(proofreadIssueFilterItems, (items) => {
  if (!items.some(item => item.value === proofreadIssueFilter.value)) {
    proofreadIssueFilter.value = 'all'
  }
})

watch(pageSize, () => { currentPage.value = 1 })
watch(totalPages, () => {
  if (currentPage.value > totalPages.value) currentPage.value = totalPages.value
  if (currentPage.value < 1) currentPage.value = 1
})

watch(previewFormat, () => {
  schedulePreview()
})

let skipLayoutWatch = false
let layoutSaveTimer: ReturnType<typeof setTimeout> | null = null
watch(bilingualLayout, (value) => {
  taskMeta.bilingualLayout = value
  if (skipLayoutWatch) return
  if (layoutSaveTimer) clearTimeout(layoutSaveTimer)
  layoutSaveTimer = setTimeout(() => {
    layoutSaveTimer = null
    void $fetch(`/api/tasks/${taskId}/review`, {
      method: 'PATCH',
      body: { entries: [], bilingualLayout: value }
    }).catch((error: any) => {
      toast.add({ title: '布局保存失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
    })
  }, 300)
  schedulePreview()
})

watch(exportMode, (mode) => {
  const next = normalizeSubtitleStylePreset(exportStyle.value, mode)
  if (next !== exportStyle.value) {
    exportStyle.value = next
    taskSubtitleStyle.value = undefined
  }
  schedulePreview()
})

watch(exportStyle, () => {
  schedulePreview()
})

onBeforeRouteLeave(() => {
  if (skipLeaveConfirm.value) return true
  return confirmLeaveIfDirty()
})

function isEditableTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
}

function isInteractiveTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest('button, a, summary, input, textarea, select, [role="button"], [role="link"], [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'))
}

function isReviewEntryTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest('[data-review-entry], [id^="review-entry-"]'))
}

function isPageOrEntryContainer(target: EventTarget | null) {
  if (typeof document === 'undefined') return false
  if (target === document.body || target === document.documentElement) return true
  return isReviewEntryTarget(target) && !isInteractiveTarget(target)
}

function isAudioOrEntryContext(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return target instanceof HTMLAudioElement || Boolean(target.closest('audio')) || isReviewEntryTarget(target)
}

function focusEntryByOffset(offset: number) {
  const list = filteredEntries.value
  if (!list.length) return
  const currentIndex = focusedSubtitleId.value
    ? list.findIndex(entry => String(entry.subtitleId) === focusedSubtitleId.value)
    : -1
  let nextIndex = currentIndex < 0 ? (offset > 0 ? 0 : list.length - 1) : currentIndex + offset
  nextIndex = Math.max(0, Math.min(list.length - 1, nextIndex))
  const entry = list[nextIndex]
  if (!entry) return
  focusedSubtitleId.value = String(entry.subtitleId)
  const nextPage = Math.floor(nextIndex / pageSize.value) + 1
  if (nextPage !== currentPage.value) currentPage.value = nextPage
  nextTick(() => {
    const element = document.getElementById(`review-entry-${entry.subtitleId}`) as HTMLElement | null
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    element?.focus()
  })
}

async function loadVersions() {
  versionsLoading.value = true
  try {
    const response: any = await $fetch(`/api/tasks/${taskId}/versions`)
    versions.value = response.versions || []
  } catch (error: any) {
    toast.add({ title: '版本加载失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    versionsLoading.value = false
  }
}

async function openVersions() {
  versionsOpen.value = true
  await loadVersions()
  if (!compareA.value && versions.value.length) compareA.value = versions.value[versions.value.length - 1]?.id || null
  if (!compareB.value) compareB.value = 'current'
  await Promise.all([loadCompareSide('a'), loadCompareSide('b')])
}

async function entriesForVersion(target: string | number | null) {
  if (target === null || target === '') return []
  if (target === 'current') return currentCompareEntries.value
  const id = Number(target)
  if (!Number.isInteger(id) || id <= 0) return []
  if (versionCache.value[id]) return versionCache.value[id]!
  const response: any = await $fetch(`/api/tasks/${taskId}/versions/${id}`)
  const entries = response?.version?.entries || []
  versionCache.value[id] = entries
  return entries
}

async function loadCompareSide(side: 'a' | 'b') {
  const target = side === 'a' ? compareA.value : compareB.value
  compareLoading.value = true
  try {
    const result = await entriesForVersion(target)
    if (side === 'a') compareEntriesA.value = result
    else compareEntriesB.value = result
  } catch (error: any) {
    toast.add({ title: '版本内容加载失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    compareLoading.value = false
  }
}

function applyDiffRow(row: ReviewDiffRow, side: 'a' | 'b') {
  const entry = entries.value.find(item => String(item.subtitleId) === row.subtitleId)
  if (!entry) return
  const text = side === 'a' ? row.aText : row.bText
  entry.translatedText = text
  entry.finalText = text
  entry.reviewStatus = 'edited'
  entry.edited = true
}

function applyAllFromDiff(side: 'a' | 'b') {
  for (const row of diffRows.value) applyDiffRow(row, side)
  toast.add({ title: `已采用 ${side.toUpperCase()} 的 ${diffRows.value.length} 条差异`, description: '修改尚未保存，请点击“保存修改”。', color: 'success' })
}

async function applyVersion(version: any) {
  if (reviewBusy.value) {
    toast.add({ title: '操作进行中', description: '请等待当前操作完成后再回滚版本。', color: 'warning' })
    return
  }
  if (!(await ensureAllSaved('回滚'))) return
  if (!(await ensureNoActiveReviewJob('回滚'))) return
  if (!(await confirm({
    title: `回滚到 v${version.versionNo}？`,
    description: `将用该版本替换当前核对工作区（${version.entryCount} 条字幕），不会自动覆盖已导出的文件。回滚会生成一个新的历史版本。`,
    confirmLabel: '回滚',
    color: 'warning'
  }))) return
  try {
    const result: any = await $fetch(`/api/tasks/${taskId}/versions/${version.id}/apply`, { method: 'POST' })
    versionsOpen.value = false
    await Promise.all([loadReview(), loadPreview(), refreshProofreadCacheState()])
    toast.add({ title: '已回滚', description: `已应用 ${result.applied || version.entryCount} 条字幕；需要时请重新导出。`, color: 'success' })
  } catch (error: any) {
    toast.add({ title: '回滚失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  }
}

async function saveCurrentVersion() {
  if (reviewBusy.value) {
    toast.add({ title: '操作进行中', description: '请等待当前操作完成后再保存版本。', color: 'warning' })
    return
  }
  if (!(await ensureAllSaved('保存版本'))) return
  const label = typeof window !== 'undefined' ? window.prompt('版本标签', '手动版本') : '手动版本'
  if (label === null) return
  versionSaving.value = true
  try {
    await $fetch(`/api/tasks/${taskId}/versions`, { method: 'POST', body: { label: label || '手动版本' } })
    await loadVersions()
    toast.add({ title: '版本已保存', color: 'success' })
  } catch (error: any) {
    toast.add({ title: '保存版本失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    versionSaving.value = false
  }
}

async function startAb() {
  if (reviewBusy.value) {
    toast.add({ title: '操作进行中', description: '请等待当前操作完成后再生成 A/B 版本。', color: 'warning' })
    return
  }
  if (!(await ensureAllSaved('生成 A/B'))) return
  if (!(await ensureNoActiveReviewJob('生成 A/B'))) return
  abStarting.value = true
  try {
    const response: any = await $fetch(`/api/tasks/${taskId}/ab`, {
      method: 'POST',
      body: { source: abForm.source, model: abForm.model.trim() || undefined, label: abForm.label.trim() || undefined }
    })
    const job = response?.job
    if (!job?.id) throw new Error('未能创建 A/B 任务')
    toast.add({ title: 'A/B 版本生成中', description: '完成后会在版本列表中显示', color: 'info' })
    await waitForReviewJob(job.id)
    abOpen.value = false
    await loadVersions()
    versionsOpen.value = true
    toast.add({ title: 'A/B 版本已生成', color: 'success' })
  } catch (error: any) {
    if (!isCancelledPollError(error)) toast.add({ title: 'A/B 生成失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
  } finally {
    abStarting.value = false
  }
}

function diffStatusLabel(status: ReviewDiffRow['status']) {
  return status === 'added' ? '新增' : status === 'removed' ? '删除' : '修改'
}

function formatDate(value: string | undefined) {
  return formatDateTime(value, timeZone)
}

function undoReview() {
  if (reviewHistory.undo()) {
    toast.add({ title: '已撤销', description: '可继续按 Ctrl/Cmd+Shift+Z 重做', color: 'neutral' })
  }
}

function redoReview() {
  if (reviewHistory.redo()) {
    toast.add({ title: '已重做', color: 'neutral' })
  }
}

function nudgeFocusedTime(deltaMs: number) {
  const entry = entries.value.find(item => String(item.subtitleId) === focusedSubtitleId.value)
  if (!entry) return
  const start = srtTimeToSeconds(entry.startTime)
  const end = srtTimeToSeconds(entry.endTime)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return
  entry.startTime = formatSecondsToSrtTime(Math.max(0, start + deltaMs / 1000))
  entry.endTime = formatSecondsToSrtTime(Math.max(0.001, end + deltaMs / 1000))
  markEdited(entry)
}

function toggleAudioPlayback() {
  const audio = audioEl.value
  if (!audio) return
  if (audio.paused) void audio.play().catch(() => undefined)
  else audio.pause()
}

function focusSearchInput() {
  const input = document.querySelector('input[aria-label="搜索字幕内容"]') as HTMLInputElement | null
  input?.focus()
}

function closeReviewLayers() {
  if (versionsOpen.value || abOpen.value || previewOpen.value || exportSettingsOpen.value || styleDrawerOpen.value || proofreadDrawerOpen.value) {
    versionsOpen.value = false
    abOpen.value = false
    previewOpen.value = false
    exportSettingsOpen.value = false
    styleDrawerOpen.value = false
    proofreadDrawerOpen.value = false
    return true
  }
  return false
}

function handleShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented) return
  const mod = event.metaKey || event.ctrlKey
  const key = event.key.toLowerCase()
  if (mod && key === 's') {
    event.preventDefault()
    if (!retranslateBusy.value) void saveChanges().catch(() => {})
    return
  }
  if (mod && key === 'z') {
    if (isEditableTarget(event.target)) return
    event.preventDefault()
    if (event.shiftKey) redoReview()
    else undoReview()
    return
  }
  if (mod && key === 'y') {
    if (isEditableTarget(event.target)) return
    event.preventDefault()
    redoReview()
    return
  }
  if (isEditableTarget(event.target)) return
  if ((event.key === 'Enter' || event.code === 'Space') && isInteractiveTarget(event.target)) return
  if (event.key === 'Escape') {
    if (closeReviewLayers()) event.preventDefault()
    return
  }
  if (event.key === '/' && !mod && !event.altKey) {
    event.preventDefault()
    focusSearchInput()
    return
  }
  if (event.code === 'Space' && clipUrl.value && isAudioOrEntryContext(event.target)) {
    event.preventDefault()
    toggleAudioPlayback()
    return
  }
  if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault()
    const step = event.shiftKey ? 100 : 10
    nudgeFocusedTime(event.key === 'ArrowUp' ? -step : step)
    return
  }
  if (event.key === 'j' || event.key === 'J') {
    event.preventDefault()
    focusEntryByOffset(1)
  } else if (event.key === 'k' || event.key === 'K') {
    event.preventDefault()
    focusEntryByOffset(-1)
  } else if (event.key === 'Enter' && focusedSubtitleId.value && isPageOrEntryContainer(event.target)) {
    event.preventDefault()
    const element = document.getElementById(`review-entry-${focusedSubtitleId.value}`)
    element?.querySelector('textarea')?.focus()
  }
}

async function resumeActiveReviewJob() {
  try {
    const jobs = (await fetchRecentReviewJobs())
      .filter(job => String(job.kind || 'retranslate') === 'retranslate')
    const active = jobs
      .filter(job => ['queued', 'running'].includes(String(job.status)))
      .sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt)))
    if (!active.length) {
      const failed = jobs.find(job => String(job.status) === 'error')
      if (failed) {
        toast.add({
          title: '上次后台重译未完成',
          description: String(failed.error || '部分字幕未成功翻译，旧译文已保留'),
          color: 'warning'
        })
      }
      return
    }
    retranslating.value = true
    const affectedIds = new Set<string>()
    let completedCount = 0
    for (const job of active) {
      retranslateProgress.value = { completed: Number(job.completed || 0), total: Number(job.total || 0) }
      try {
        const completedJob: any = await waitForReviewJob(job.id)
        const resultEntries = Array.isArray(completedJob?.result?.entries) ? completedJob.result.entries : []
        for (const entry of resultEntries) affectedIds.add(String(entry.subtitleId))
        completedCount += Number(completedJob?.result?.updated || 0) || resultEntries.filter((entry: any) => !entry?.failed).length
      } catch (error: any) {
        if (isCancelledPollError(error)) throw error
        toast.add({ title: '后台任务未完成', description: error?.data?.message || error?.message || '请稍后刷新核对页查看结果', color: 'warning' })
      }
    }
    await Promise.all([refreshEntriesAfterRetranslate(Array.from(affectedIds)), loadPreview(), refreshProofreadCacheState()])
    toast.add({ title: `后台重译已完成 ${completedCount} 条字幕`, description: '当前译文和最终导出已更新。', color: 'success' })
  } catch (error: any) {
    if (!isCancelledPollError(error)) toast.add({ title: '后台重译未完成', description: error?.data?.message || error?.message || '请稍后刷新核对页查看结果', color: 'warning' })
  } finally {
    retranslating.value = false
    retranslateProgress.value = null
  }
}

onMounted(async () => {
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('keydown', handleShortcut)
  try {
    await loadReview()
    await Promise.all([loadPreview(), loadCachedProofread('consistency', true)])
    void resumeActiveReviewJob()
  } catch (error: any) {
    toast.add({ title: '核对页加载失败', description: error?.data?.message || error?.message || '请返回历史页后重试', color: 'error' })
  }
})

onBeforeUnmount(() => {
  reviewPollGeneration += 1
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  if (previewDebounceTimer) clearTimeout(previewDebounceTimer)
  if (layoutSaveTimer) clearTimeout(layoutSaveTimer)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  window.removeEventListener('keydown', handleShortcut)
})
</script>
