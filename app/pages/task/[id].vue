<template>
  <AppContainer size="narrow" class="space-y-6">
    <PageHeader
      :title="task.step === 'done' ? '翻译任务完成' : task.step === 'cancelled' ? '翻译任务已取消' : task.step === 'error' ? '翻译任务失败' : task.step === 'review' ? '字幕待核对' : '翻译任务进行中'"
      :description="`任务 ID: ${$route.params.id}`"
      :breadcrumb="[{ label: '翻译历史', icon: 'i-lucide-history', to: '/history' }, { label: '任务详情' }]"
    >
      <p v-if="task.filePath" class="text-xs text-gray-500 break-all dark:text-gray-400">{{ task.rootName || '默认媒体库' }} · {{ task.filePath }}</p>
      <p v-if="task.contentTitle" class="text-xs text-primary-700 break-all dark:text-primary-300">作品：{{ task.contentTitle }}</p>
      <template #actions>
        <AppStatusBadge :status="statusBadgeStatus" :label="statusBadgeLabel" />
        <UButton label="返回历史" icon="i-lucide-arrow-left" variant="soft" color="neutral" to="/history" />
      </template>
    </PageHeader>

    <div v-if="initialLoading && !initialLoadError" class="app-card flex items-center gap-2 p-4 text-sm text-gray-500 dark:text-gray-400" role="status">
      <UIcon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" />
      正在加载任务详情...
    </div>
    <div v-else-if="initialLoadError" class="app-info-error flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
      <div class="space-y-1">
        <p class="font-semibold">任务详情加载失败</p>
        <p class="text-xs leading-5 opacity-90">{{ initialLoadError }}</p>
      </div>
      <UButton label="重试" icon="i-lucide-refresh-cw" size="sm" color="error" variant="soft" :loading="initialLoading" @click="retryInitialLoad" />
    </div>
    <div v-else class="app-section space-y-5">
      <section class="space-y-4" aria-label="任务进度">
        <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0 space-y-1.5">
              <p class="app-meta font-medium">当前阶段</p>
              <h3 class="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-gray-100" aria-live="polite">
                <UIcon :name="stepIcon" class="h-5 w-5 shrink-0" :class="task.step === 'done' ? 'text-success-500' : task.step === 'error' || task.step === 'cancelled' ? 'text-error-500' : 'animate-pulse text-primary-700 dark:text-primary-400'" />
                <span>{{ statusLabel }}</span>
              </h3>
              <p v-if="task.stepMessage" class="app-caption line-clamp-2">{{ task.stepMessage }}</p>
            </div>
            <div class="text-right">
              <p class="app-meta font-medium">总进度</p>
              <p class="text-3xl font-semibold tabular-nums text-gray-900 dark:text-gray-200">{{ task.step === 'done' ? 100 : task.progress }}%</p>
            </div>
          </div>
          <UProgress :model-value="task.step === 'done' ? 100 : task.progress" aria-label="任务进度" size="xl" :color="task.step === 'error' || task.step === 'cancelled' ? 'error' : task.step === 'done' ? 'success' : 'primary'" class="h-2.5 rounded-full overflow-hidden" />

          <div v-if="showStepProgress" class="space-y-1.5">
            <div class="flex items-center justify-between gap-3">
              <span class="app-meta truncate">当前阶段进度</span>
              <span class="app-meta shrink-0 font-medium">{{ stepProgressValue }}%</span>
            </div>
            <UProgress :model-value="stepProgressValue" aria-label="当前阶段进度" size="sm" :color="task.step === 'error' || task.step === 'cancelled' ? 'error' : 'primary'" />
          </div>

          <TaskTimingCard :task="task" :time-zone="timeZone" />

          <div class="flex flex-wrap items-center gap-2 border-t border-gray-200/70 pt-4 dark:border-gray-800">
            <template v-if="task.step === 'done'">
              <UButton label="下载结果" icon="i-lucide-download" color="primary" :loading="downloadingResult" :disabled="downloadingResult" @click="downloadSrt" />
              <UButton label="进入核对" icon="i-lucide-list-checks" color="warning" variant="soft" :loading="openingReview" :disabled="openingReview" @click="openReviewPage()" />
              <UButton label="下载原始" icon="i-lucide-file-text" color="neutral" variant="soft" :loading="downloadingOriginal" :disabled="downloadingOriginal" @click="downloadOriginal" />
            </template>
            <UButton v-else-if="task.step === 'review'" label="进入核对" icon="i-lucide-list-checks" color="warning" variant="soft" :loading="openingReview" :disabled="openingReview" @click="openReviewPage()" />
            <template v-else-if="!['error', 'cancelled'].includes(String(task.step))">
              <UButton v-if="task.step === 'paused' && !task.pauseRequested" label="继续任务" icon="i-lucide-play" color="primary" :loading="resuming" @click="resumeTask" />
              <UButton v-else-if="pausePending" label="暂停中…" icon="i-lucide-loader-2" color="warning" variant="soft" loading disabled />
              <UButton v-else-if="canPauseTask" label="暂停任务" icon="i-lucide-pause" color="warning" variant="soft" :loading="pausing" @click="pauseTask" />
              <UButton v-if="['queued', 'probing', 'extracting', 'extracting_audio', 'transcribing', 'ocr', 'parsing', 'translating', 'exporting', 'paused', 'retrying'].includes(String(task.step))" label="取消任务" icon="i-lucide-octagon-x" color="error" variant="ghost" class="sm:ml-auto" :loading="cancelling" @click="cancelTask" />
            </template>
            <UButton v-if="isTerminalTask" label="返回首页" icon="i-lucide-home" color="neutral" variant="soft" to="/" class="sm:ml-auto" />
          </div>
      </section>

        <div v-if="(task.step === 'error' || task.step === 'cancelled') && task.error" class="app-info-error flex items-start gap-3 p-3 sm:p-4">
          <UIcon name="i-lucide-alert-circle" class="mt-0.5 h-5 w-5 shrink-0 text-error-600 dark:text-error-400" />
          <div class="space-y-1">
            <p class="text-sm font-semibold">{{ task.step === 'cancelled' ? '任务已取消' : '处理出错' }}</p>
            <p class="text-xs leading-6 opacity-90">{{ task.error }}</p>
          </div>
        </div>

        <div v-if="task.step === 'error' && failureSummary" class="app-info-warning space-y-3 p-3 sm:p-4">
          <div class="flex items-start gap-3">
            <UIcon :name="failureSummary.icon" class="mt-0.5 h-5 w-5 shrink-0 text-warning-600 dark:text-warning-400" />
            <div class="min-w-0 space-y-1">
              <p class="text-sm font-semibold">{{ failureSummary.title }}</p>
              <p class="text-xs leading-6 opacity-90">{{ failureSummary.summary }}</p>
            </div>
          </div>
          <div class="grid gap-2 sm:grid-cols-3">
            <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
              <p class="app-meta font-medium">失败类型</p>
              <p class="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{{ failureSummary.typeLabel }}</p>
            </div>
            <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10 sm:col-span-2">
              <p class="app-meta font-medium">关键细节</p>
              <p class="mt-1 break-words text-sm font-medium text-gray-900 dark:text-gray-100">{{ failureSummary.detail }}</p>
            </div>
          </div>
        </div>

        <section class="space-y-3" aria-label="任务概览">
          <div class="flex flex-wrap items-end justify-between gap-2">
            <p class="app-section-title">任务概览</p>
          </div>
          <div class="app-stat-grid">
            <div class="app-stat sm:col-span-2">
              <p class="app-meta font-medium">输出</p>
              <p class="mt-1 break-words text-sm font-medium text-gray-800 dark:text-gray-100">{{ taskOutputSummary }}</p>
            </div>
            <div class="app-stat">
              <p class="app-meta font-medium">字幕来源</p>
              <p class="mt-1 break-words text-sm font-medium text-gray-800 dark:text-gray-100">{{ sourceTypeLabel }}</p>
            </div>
            <div class="app-stat">
              <p class="app-meta font-medium">目标语言</p>
              <p class="mt-1 break-words text-sm font-medium text-gray-800 dark:text-gray-100">{{ task.targetLanguage === 'zh-CN' ? '简体中文' : (task.targetLanguage || '自动') }}</p>
            </div>
            <div class="app-stat sm:col-span-2">
              <p class="app-meta font-medium">翻译模型</p>
              <p class="mt-1 break-all text-sm font-medium text-gray-800 dark:text-gray-100" :title="modelDisplayText">{{ modelDisplayText }}</p>
            </div>
            <div class="app-stat">
              <p class="app-meta font-medium">媒体库</p>
              <p class="mt-1 truncate text-sm font-medium text-gray-800 dark:text-gray-100" :title="task.rootName || '默认媒体库'">{{ task.rootName || '默认媒体库' }}</p>
            </div>
            <div class="app-stat">
              <p class="app-meta font-medium">{{ showRecognitionProgress ? '识别进度' : '分块进度' }}</p>
              <p v-if="showRecognitionProgress" class="mt-1 break-words text-sm font-medium text-gray-800 dark:text-gray-100">{{ task.stepMessage || '等待识别完成后分块' }}</p>
              <p v-else-if="task.step === 'done'" class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">已完成</p>
              <p v-else class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ task.completedChunks || 0 }} / {{ task.totalChunks || '-' }}</p>
            </div>
            <template v-if="['asr', 'ocr'].includes(task.sourceType)">
              <div class="app-stat">
                <p class="app-meta font-medium">源语言</p>
                <p class="mt-1 break-words text-sm font-medium text-gray-800 dark:text-gray-100">{{ task.sourceLanguage || (isSourceRecognitionStage ? '待识别' : '自动检测') }}</p>
              </div>
              <div class="app-stat">
                <p class="app-meta font-medium">ASR 置信度</p>
                <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ task.asrConfidence != null ? `${(Number(task.asrConfidence) * 100).toFixed(1)}%` : (isSourceRecognitionStage ? '识别完成后显示' : '-') }}</p>
              </div>
            </template>
          </div>
        </section>

        <div class="flex flex-wrap items-center gap-1 rounded-xl border border-gray-200/70 bg-gray-50/70 p-1 dark:border-gray-800 dark:bg-gray-900/40" role="tablist" aria-label="任务详情">
          <button
            v-for="tab in tabs"
            :id="`task-tab-${tab.value}`"
            :key="tab.value"
            type="button"
            role="tab"
            :aria-selected="activeTab === tab.value"
            :aria-controls="`task-tabpanel-${tab.value}`"
            :tabindex="activeTab === tab.value ? 0 : -1"
            class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm"
            :class="activeTab === tab.value ? 'bg-white text-primary-700 shadow-sm dark:bg-gray-950 dark:text-primary-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'"
            @click="activeTab = tab.value"
            @keydown="onTabKeydown($event, tab.value)"
          >
            {{ tab.label }}
            <span v-if="tab.value === 'logs' && logs.length" class="app-pill app-pill-neutral px-1.5 text-xs font-semibold">{{ logs.length }}</span>
            <span v-else-if="tab.value === 'diagnostics' && reviewDiagnosticsIssues.length" class="app-pill app-pill-warning px-1.5 text-xs font-semibold">{{ reviewDiagnosticsIssues.length }}</span>
          </button>
        </div>

        <div id="task-tabpanel-overview" v-show="activeTab === 'overview'" class="space-y-3" role="tabpanel" aria-labelledby="task-tab-overview">
          <p class="app-section-title">任务信息</p>
          <div class="app-stat-grid sm:grid-cols-2 xl:grid-cols-4">
            <div class="app-stat">
              <p class="app-meta font-medium">任务文件</p>
              <p class="mt-1 break-all text-sm font-medium text-gray-800 dark:text-gray-100">{{ task.filePath || '—' }}</p>
            </div>
            <div class="app-stat">
              <p class="app-meta font-medium">作品</p>
              <p class="mt-1 break-words text-sm font-medium text-gray-800 dark:text-gray-100">{{ task.contentTitle || '—' }}</p>
            </div>
            <div class="app-stat">
              <p class="app-meta font-medium">创建时间</p>
              <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ task.createdAt ? formatDateTime(task.createdAt, timeZone) : '—' }}</p>
            </div>
            <div class="app-stat">
              <p class="app-meta font-medium">更新时间</p>
              <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ task.updatedAt ? formatDateTime(task.updatedAt, timeZone) : '—' }}</p>
            </div>
          </div>
          <div v-if="task.contentBackground" class="space-y-1">
            <p class="app-meta font-medium">内容背景</p>
            <p class="whitespace-pre-wrap break-words text-sm leading-6 text-gray-700 dark:text-gray-300">{{ task.contentBackground }}</p>
          </div>
          <div v-if="task.customInstructions" class="space-y-1">
            <p class="app-meta font-medium">自定义要求</p>
            <p class="whitespace-pre-wrap break-words text-sm leading-6 text-gray-700 dark:text-gray-300">{{ task.customInstructions }}</p>
          </div>
        </div>

        <TaskLogsPanel
          id="task-tabpanel-logs"
          v-show="activeTab === 'logs'"
          role="tabpanel"
          aria-labelledby="task-tab-logs"
          :logs="logs"
          :current-text="task.currentText"
          :current-text-timestamp="currentTextTimestamp"
        />
        <div id="task-tabpanel-asr" v-show="activeTab === 'asr'" class="space-y-4" role="tabpanel" aria-labelledby="task-tab-asr">
          <div v-if="asrLoading && !asrRun && !asrPartial" class="app-card flex items-center gap-2 p-4 text-sm text-gray-500 dark:text-gray-400">
            <UIcon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" />
            正在加载 ASR 识别结果...
          </div>
          <div v-if="asrError" class="app-info-banner app-info-error flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between" role="alert">
            <div class="min-w-0">
              <p class="font-medium">ASR 识别结果加载失败</p>
              <p class="mt-0.5 break-all opacity-80">{{ asrError }}</p>
            </div>
            <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="asrLoading" @click="loadAsrDetails()" />
          </div>
          <template v-if="asrRun || asrPartial">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="app-section-title">{{ asrRun ? '识别概览' : '语音识别进度' }}</p>
                <p v-if="asrPartial && !asrRun" class="app-meta mt-0.5">已识别内容会随分段完成持续追加，当前分段进度见上方任务进度。</p>
              </div>
              <span v-if="asrRun" class="app-pill app-pill-success">已完成</span>
              <span v-else class="app-pill" :class="asrPartial?.active ? 'app-pill-primary' : 'app-pill-neutral'">{{ asrPartialStatusText }}</span>
            </div>

            <div v-if="asrRun" class="app-stat-grid">
              <div class="app-stat">
                <p class="app-meta font-medium">引擎 / 模型</p>
                <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ asrRun.engine }} · {{ asrRun.model }}</p>
              </div>
              <div class="app-stat">
                <p class="app-meta font-medium">源语言</p>
                <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ asrRun.language }}</p>
              </div>
              <div class="app-stat">
                <p class="app-meta font-medium">平均置信度</p>
                <p class="mt-1 text-sm font-medium" :class="Number(asrRun.confidence) < 0.6 ? 'text-warning-600 dark:text-warning-400' : 'text-success-600 dark:text-success-400'">
                  {{ (Number(asrRun.confidence || 0) * 100).toFixed(1) }}%
                </p>
              </div>
              <div class="app-stat">
                <p class="app-meta font-medium">RTF</p>
                <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ Number(asrRun.rtf || 0).toFixed(3) }}</p>
              </div>
            </div>

            <div v-else class="app-stat-grid">
              <div class="app-stat">
                <p class="app-meta font-medium">识别状态</p>
                <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ asrPartialStatusText }}</p>
              </div>
              <div class="app-stat">
                <p class="app-meta font-medium">已完成分段</p>
                <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ asrPartial?.doneChunks || 0 }}</p>
              </div>
              <div class="app-stat">
                <p class="app-meta font-medium">已识别片段</p>
                <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ asrPartial?.totalSegments || asrSegments.length }} 条</p>
              </div>
              <div class="app-stat">
                <p class="app-meta font-medium">最后更新</p>
                <p class="mt-1 text-sm font-medium text-gray-800 dark:text-gray-100">{{ asrPartial?.updatedAt ? formatDateTime(asrPartial.updatedAt, timeZone) : '-' }}</p>
              </div>
            </div>

            <div class="app-card p-4">
              <div class="mb-3 flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <p class="app-section-title">{{ asrRun ? '识别分段' : '实时识别结果' }}</p>
                  <p class="app-meta">最多展示前 500 条，低置信度标黄</p>
                </div>
                <UBadge color="neutral" variant="subtle" class="shrink-0">{{ asrSegments.length }} 条</UBadge>
              </div>
              <div v-if="!asrSegments.length" class="app-card border-dashed px-3 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                {{ asrError ? '识别分段加载失败，请使用上方重试。' : '等待第一个识别分段完成...' }}
              </div>
              <div v-else class="max-h-[50vh] space-y-2 overflow-y-auto pr-1 custom-scrollbar">
                <div v-for="segment in asrSegments" :key="segment.id" class="rounded-lg border px-3 py-2" :class="Number(segment.confidence) < 0.6 ? 'border-warning-200 bg-warning-50/60 dark:border-warning-900/40 dark:bg-warning-950/15' : 'border-gray-100 bg-gray-50/60 dark:border-gray-800 dark:bg-gray-900/30'">
                  <div class="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
                    <span>{{ (Number(segment.startMs) / 1000).toFixed(2) }}s → {{ (Number(segment.endMs) / 1000).toFixed(2) }}s</span>
                    <div class="flex items-center gap-1.5">
                      <UBadge v-if="segment.speaker" color="primary" variant="subtle" size="sm">{{ segment.speaker }}</UBadge>
                      <span>置信度 {{ (Number(segment.confidence || 0) * 100).toFixed(0) }}%</span>
                    </div>
                  </div>
                  <p class="text-sm leading-6 text-gray-800 dark:text-gray-100 whitespace-pre-wrap break-words">{{ segment.text }}</p>
                </div>
              </div>
            </div>
          </template>
          <div v-else-if="!asrError && !asrLoading" class="app-card p-4 text-sm text-gray-500 dark:text-gray-400">
            {{ ['extracting_audio', 'transcribing', 'paused'].includes(String(task.step || '')) ? '正在等待第一个 ASR 识别分段完成...' : '暂无 ASR 识别结果。' }}
          </div>
        </div>

        <div id="task-tabpanel-diagnostics" v-show="activeTab === 'diagnostics'" class="space-y-4" role="tabpanel" aria-labelledby="task-tab-diagnostics">
        <div v-if="qualityRun" class="app-card p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0">
              <p class="app-section-title">双模型质量校验</p>
              <p class="app-meta">{{ qualityRun.model }} · 已校验 {{ qualityRun.entriesChecked }} 条 · {{ qualityRun.status }}</p>
            </div>
            <UBadge :color="qualityRun.avgScore < qualityThreshold ? 'warning' : 'success'" variant="subtle">平均 {{ (Number(qualityRun.avgScore) * 100).toFixed(1) }}%</UBadge>
          </div>
          <div class="mt-3 flex flex-wrap gap-1.5">
            <UBadge v-for="(count, issue) in qualityRun.issueSummary" :key="issue" color="error" variant="subtle" size="sm">{{ issue }} × {{ count }}</UBadge>
            <span v-if="!Object.keys(qualityRun.issueSummary || {}).length" class="app-caption">未发现明确质量问题</span>
          </div>
          <p v-if="qualityRun.error" class="mt-2 text-xs text-error-600 dark:text-error-400">{{ qualityRun.error }}</p>
        </div>
        <details v-if="showDiagnosticsSection" class="app-card p-4">
          <summary class="cursor-pointer list-none flex items-center justify-between gap-3" title="连接状态、翻译模式与用量统计">
            <p class="app-section-title">诊断信息</p>
            <UIcon name="i-lucide-chevron-down" class="w-4 h-4 text-gray-400 dark:text-gray-500" />
          </summary>

          <div class="mt-4 space-y-4">
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div class="app-card-muted p-3">
                <p class="app-meta font-medium">翻译模式</p>
                <p class="mt-1 text-sm font-medium text-gray-700 dark:text-gray-300">{{ translationModeLabel }}</p>
              </div>
              <div class="app-card-muted p-3">
                <p class="app-meta font-medium">连接状态</p>
                <p class="mt-1 text-sm font-medium text-gray-700 dark:text-gray-300">{{ connectionBanner?.title || '无' }}</p>
              </div>
            </div>

            <div v-if="connectionBanner" class="app-info-banner items-start p-3 sm:p-4" :class="connectionBannerClass">
              <UIcon :name="connectionBanner.icon" class="mt-0.5 h-5 w-5 shrink-0" :class="connectionBanner.iconClass" />
              <div class="space-y-1">
                <p class="text-sm font-semibold" :class="connectionBanner.titleClass">{{ connectionBanner.title }}</p>
                <p class="text-xs leading-6" :class="connectionBanner.textClass">{{ connectionBanner.message }}</p>
              </div>
            </div>

            <div v-if="reviewDiagnosticsIssues.length" class="app-info-warning space-y-3 p-3 sm:p-4">
              <div class="flex items-start gap-3">
                <UIcon name="i-lucide-badge-alert" class="mt-0.5 h-5 w-5 shrink-0 text-warning-600 dark:text-warning-400" />
                <div class="min-w-0 space-y-1">
                  <p class="text-sm font-semibold">字幕异常诊断</p>
                  <p class="text-xs leading-6 opacity-90">已聚合当前任务进入核对阶段的异常类型与受影响字幕 ID，便于快速定位问题块。</p>
                </div>
              </div>

              <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <div v-for="issue in reviewDiagnosticsIssues" :key="issue.reason" class="space-y-2 rounded-lg border border-warning-200/60 bg-white/60 px-3 py-3 dark:border-warning-900/40 dark:bg-black/10">
                  <div class="flex items-center justify-between gap-2">
                    <p class="text-xs font-semibold text-gray-900 dark:text-gray-100">{{ reviewReasonLabel(issue.reason) }}</p>
                    <UBadge color="warning" variant="subtle" size="sm">{{ issue.count }} 条</UBadge>
                  </div>
                  <div v-if="issue.subtitleIds.length" class="flex flex-wrap gap-1.5">
                    <UButton
                      v-for="subtitleId in issue.subtitleIds"
                      :key="subtitleId"
                      :label="`#${subtitleId}`"
                      size="xs"
                      color="warning"
                      variant="ghost"
                      class="px-1.5"
                      @click="openReviewPage(subtitleId)"
                    />
                  </div>
                  <p v-else class="app-meta">暂无 ID</p>
                </div>
              </div>
            </div>

            <div v-if="task.step === 'done'" class="space-y-3">
              <div class="flex items-center justify-between">
                <UButton :label="showResponses ? '隐藏用量统计' : '查看用量统计'" icon="i-lucide-chart-column-big" color="neutral" variant="ghost" @click="showResponses = !showResponses" />
              </div>

              <div v-if="showResponses" class="app-card space-y-4 p-3 sm:p-4">
                <div v-if="responsesLoading" class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                  <UIcon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" /> 加载用量统计...
                </div>
                <div v-else-if="responsesSummary" class="space-y-4">
                  <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <div class="app-card-muted p-3"><span class="app-meta">分块数</span><p class="mt-0.5 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responsesSummary.totalChunks }}</p></div>
                    <div class="app-card-muted p-3"><span class="app-meta">输入令牌</span><p class="mt-0.5 text-sm font-semibold text-warning-600 dark:text-warning-400">{{ responsesSummary.totalPromptTokens.toLocaleString() }}</p></div>
                    <div class="app-card-muted p-3"><span class="app-meta">输出令牌</span><p class="mt-0.5 text-sm font-semibold text-success-600 dark:text-success-400">{{ responsesSummary.totalCompletionTokens.toLocaleString() }}</p></div>
                    <div class="app-card-muted p-3"><span class="app-meta">总令牌</span><p class="mt-0.5 text-sm font-semibold text-primary-700 dark:text-primary-300">{{ responsesSummary.totalTokens.toLocaleString() }}</p></div>
                  </div>
                  <div v-if="responseDiagnosticsSummary" class="app-info-warning space-y-3 p-3 sm:p-4">
                    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div class="space-y-1">
                        <p class="text-sm font-semibold" title="完整请求与返回保留在下方折叠区">翻译返回诊断摘要</p>
                        <p class="app-meta opacity-90">{{ responseDiagnosticsSummary.overviewText }}</p>
                      </div>
                      <UBadge color="warning" variant="subtle">{{ responseDiagnosticsSummary.totalIssues }} 个异常块</UBadge>
                    </div>
                    <div class="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
                      <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
                        <p class="app-meta font-medium">结构化返回</p>
                        <p class="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responseDiagnosticsSummary.structuredChunks }}</p>
                      </div>
                      <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
                        <p class="app-meta font-medium">纯文本返回</p>
                        <p class="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responseDiagnosticsSummary.plainChunks }}</p>
                      </div>
                      <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
                        <p class="app-meta font-medium">空响应/异常</p>
                        <p class="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responseDiagnosticsSummary.emptyChunks }}</p>
                      </div>
                      <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
                        <p class="app-meta font-medium">拒答/过滤</p>
                        <p class="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responseDiagnosticsSummary.refusalChunks + responseDiagnosticsSummary.filteredChunks }}</p>
                      </div>
                      <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
                        <p class="app-meta font-medium">缺条块数</p>
                        <p class="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responseDiagnosticsSummary.missingIdChunks }}</p>
                      </div>
                      <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
                        <p class="app-meta font-medium">解析丢失块数</p>
                        <p class="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responseDiagnosticsSummary.chunksWithParseLoss }}</p>
                      </div>
                      <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
                        <p class="app-meta font-medium">重试块数</p>
                        <p class="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responseDiagnosticsSummary.retriedChunks }}</p>
                      </div>
                      <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
                        <p class="app-meta font-medium">单条补译块数</p>
                        <p class="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responseDiagnosticsSummary.singleRetriedChunks }}</p>
                      </div>
                      <div class="rounded-lg border border-warning-200/60 bg-white/60 px-3 py-2 dark:border-warning-900/40 dark:bg-black/10">
                        <p class="app-meta font-medium">回退原文块数</p>
                        <p class="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{{ responseDiagnosticsSummary.fallbackChunks }}</p>
                      </div>
                    </div>
                    <div v-if="responseDiagnosticsSummary.issues.length" class="flex flex-wrap gap-2">
                      <UBadge v-for="issue in responseDiagnosticsSummary.issues" :key="issue.issue" color="warning" variant="soft">{{ issue.label }} × {{ issue.count }}</UBadge>
                    </div>
                    <div v-if="responseDiagnosticsSummary.riskTags?.length" class="space-y-2">
                      <p class="app-meta">高风险标签分布</p>
                      <div class="flex flex-wrap gap-2">
                        <UBadge v-for="risk in responseDiagnosticsSummary.riskTags" :key="risk.tag" color="primary" variant="subtle">{{ riskTagLabel(risk.tag) }} × {{ risk.count }}</UBadge>
                      </div>
                    </div>
                  </div>
                  <div class="space-y-3">
                    <div class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                      <UIcon name="i-lucide-messages-square" class="h-4 w-4" /> AI 返回预览（默认截断，便于快速排查）
                    </div>
                    <div class="custom-scrollbar max-h-80 space-y-3 overflow-y-auto pr-1">
                      <details v-for="r in responsesRecords" :key="`preview-${r.id}`" class="app-card-muted px-3 py-3">
                        <summary class="flex cursor-pointer list-none items-center justify-between gap-3">
                          <div class="min-w-0">
                            <p class="text-xs font-semibold text-gray-800 dark:text-gray-100">块 #{{ (r.chunk_index || 0) + 1 }} · {{ r.model || '未知模型' }}</p>
                            <div class="mt-1 flex flex-wrap gap-1.5">
                              <UBadge size="xs" color="neutral" variant="subtle">{{ r.response_meta?.format || '未知格式' }}</UBadge>
                              <UBadge size="xs" :color="r.response_issue === 'empty' || r.response_issue === 'refusal' || r.response_issue === 'filtered' ? 'warning' : 'primary'" variant="subtle">{{ r.response_issue_label }}</UBadge>
                              <UBadge v-if="r.response_meta && Number(r.response_meta.expectedCount || 0) > 0" size="xs" color="neutral" variant="subtle">解析 {{ r.response_meta.parsedCount }}/{{ r.response_meta.expectedCount }}</UBadge>
                              <UBadge v-if="r.response_meta?.missingIds?.length" size="xs" color="warning" variant="soft">缺失 ID: {{ r.response_meta.missingIds.slice(0, 4).join(', ') }}{{ r.response_meta.missingIds.length > 4 ? '…' : '' }}</UBadge>
                              <UBadge v-if="r.response_meta?.chunkDiagnostics?.retryAttempts" size="xs" color="primary" variant="subtle">重试 {{ r.response_meta.chunkDiagnostics.retryAttempts }} 次</UBadge>
                              <UBadge v-if="r.response_meta?.chunkDiagnostics?.singleRetryAttempts" size="xs" color="warning" variant="subtle">单条补译 {{ r.response_meta.chunkDiagnostics.singleRetryAttempts }} 条</UBadge>
                              <UBadge v-if="r.response_meta?.chunkDiagnostics?.fallbackCount" size="xs" color="error" variant="soft">回退原文 {{ r.response_meta.chunkDiagnostics.fallbackCount }} 条</UBadge>
                              <UBadge v-for="tag in (r.response_meta?.chunkRisk?.tags || []).slice(0, 4)" :key="`${r.id}-${tag}`" size="xs" color="primary" variant="subtle">{{ riskTagLabel(tag) }}</UBadge>
                            </div>
                            <p class="app-meta mt-2 line-clamp-2 break-words">{{ r.raw_response_preview || '暂无返回内容' }}</p>
                          </div>
                          <UIcon name="i-lucide-chevron-down" class="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
                        </summary>
                        <div class="mt-3 grid gap-3 lg:grid-cols-2">
                          <div class="min-w-0 space-y-1">
                            <p class="app-meta font-medium">请求内容</p>
                            <pre class="custom-scrollbar max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-5 text-gray-600 dark:text-gray-300">{{ r.raw_request || '暂无请求内容' }}</pre>
                          </div>
                          <div class="min-w-0 space-y-1">
                            <p class="app-meta font-medium">返回内容</p>
                            <pre class="custom-scrollbar max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-5 text-gray-600 dark:text-gray-300">{{ r.raw_response || '暂无返回内容' }}</pre>
                          </div>
                        </div>
                      </details>
                    </div>
                  </div>
                  <div class="custom-scrollbar max-h-48 overflow-auto">
                    <table class="w-full min-w-[560px] text-left">
                      <thead>
                        <tr class="text-xs text-gray-500 dark:text-gray-400"><th class="pb-2 pr-4 font-medium">块</th><th class="pb-2 pr-4 font-medium">模型</th><th class="pb-2 pr-4 font-medium">输入令牌</th><th class="pb-2 pr-4 font-medium">输出令牌</th><th class="pb-2 font-medium">总计令牌</th></tr>
                      </thead>
                      <tbody class="text-gray-600 dark:text-gray-300">
                        <tr v-for="r in responsesRecords" :key="r.id" class="border-t border-gray-100 dark:border-gray-800">
                          <td class="py-1.5 pr-4 text-gray-500 dark:text-gray-400">#{{ r.chunk_index + 1 }}</td>
                          <td class="py-1.5 pr-4 text-gray-700 dark:text-gray-300">{{ r.model }}</td>
                          <td class="py-1.5 pr-4 text-warning-600 dark:text-warning-400">{{ (r.prompt_tokens || 0).toLocaleString() }}</td>
                          <td class="py-1.5 pr-4 text-success-600 dark:text-success-400">{{ (r.completion_tokens || 0).toLocaleString() }}</td>
                          <td class="py-1.5 text-primary-700 dark:text-primary-300">{{ (r.total_tokens || 0).toLocaleString() }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
                <div v-else class="text-xs text-gray-500 dark:text-gray-400">暂无可用统计。</div>
              </div>
            </div>
          </div>
        </details>
        </div>
    </div>
  </AppContainer>
</template>

<script setup lang="ts">
definePageMeta({ key: route => String(route.params.id || '') })
import { formatClock as formatClockInZone, formatDateTime } from '~~/shared/time'
import { reviewReasonLabel } from '~~/shared/reviewLabels'
import { riskTagLabel } from '~~/shared/diagnosticsLabels'
import { BILINGUAL_LAYOUT_LABELS, OUTPUT_MODE_LABELS, SOURCE_TYPE_LABELS_LONG, SUBTITLE_FORMAT_LABELS } from '~~/shared/taskLabels'
import TaskTimingCard from '~/components/TaskTimingCard.vue'
import { clientWarn } from '~/utils/clientLog'

const route = useRoute()
const timeZone = useTimeZone()

const activeTab = ref<'overview' | 'logs' | 'diagnostics' | 'asr'>('overview')
const tabs = computed<Array<{ label: string, value: 'overview' | 'logs' | 'diagnostics' | 'asr' }>>(() => {
  const list: Array<{ label: string, value: 'overview' | 'logs' | 'diagnostics' | 'asr' }> = [
    { label: '概览', value: 'overview' as const },
    { label: '日志', value: 'logs' as const },
    { label: '诊断', value: 'diagnostics' as const }
  ]
  if (['asr', 'ocr'].includes(task.value.sourceType) || ['extracting_audio', 'transcribing'].includes(String(task.value.step || ''))) {
    list.push({ label: task.value.sourceType === 'ocr' ? 'OCR 详情' : '语音识别', value: 'asr' as const })
  }
  return list
})

function onTabKeydown(event: KeyboardEvent, value: string) {
  const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
  if (!keys.includes(event.key)) return
  event.preventDefault()
  const list = tabs.value
  const currentIndex = list.findIndex(tab => tab.value === value)
  if (currentIndex < 0) return
  let nextIndex = currentIndex
  if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = list.length - 1
  else if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % list.length
  else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + list.length) % list.length
  const next = list[nextIndex]
  if (!next) return
  activeTab.value = next.value
  requestAnimationFrame(() => document.getElementById(`task-tab-${next.value}`)?.focus())
}

interface QualityRunSummary {
  id: number
  provider: string
  model: string
  status: string
  entriesChecked: number
  avgScore: number
  issueSummary: Record<string, number>
  error: string
  createdAt: string
}

interface TaskLogApiRecord {
  id?: number | string
  level?: string
  category?: 'system' | 'translation' | 'export' | 'error' | 'process'
  message: string
  createdAt: string
}

const qualityRun = ref<QualityRunSummary | null>(null)
const qualityThreshold = ref(0.7)

const task = ref<any>({
  step: 'queued',
  progress: 0,
  stepProgress: 0,
  stepMessage: '',
  completedChunks: 0,
  totalChunks: 0,
  currentText: '等待服务器响应...',
  error: null,
  model: null,
  targetLanguage: null,
  outputMode: 'translated',
  subtitleFormat: 'srt',
  bilingualLayout: 'translated_first',
  sourceType: '',
  sourceLanguage: '',
  asrConfidence: null,
  asrRunId: null,
  translationMode: 'non_stream',
  filePath: '',
  rootName: '',
  contentTitle: '',
  contentBackground: '',
  customInstructions: '',
  createdAt: '',
  updatedAt: '',
  startedAt: '',
  stepStartedAt: '',
  finishedAt: '',
  pausedAt: '',
  pausedTotalMs: 0,
  queuedAt: '',
  waitTotalMs: 0,
  activeTotalMs: 0,
  retryWaitTotalMs: 0,
  attemptStartedAt: '',
  sortOrder: null,
  pauseRequested: false,
  pauseRequestedAt: '',
  reviewDiagnostics: { totalEntries: 0, needsReview: 0, issues: [] as Array<{ reason: string, count: number, subtitleIds: string[] }> }
})

const initialLoading = ref(true)
const initialLoadError = ref('')

const taskOutputSummary = computed(() => {
  const mode = OUTPUT_MODE_LABELS[String(task.value.outputMode || 'translated')] || task.value.outputMode || '仅译文'
  const format = SUBTITLE_FORMAT_LABELS[String(task.value.subtitleFormat || 'srt')] || task.value.subtitleFormat || 'SRT'
  const layout = task.value.outputMode === 'bilingual'
    ? `（${BILINGUAL_LAYOUT_LABELS[String(task.value.bilingualLayout || 'translated_first')] || '译文在上'}）`
    : ''
  return `${mode}${layout} · ${format}`
})
const sourceTypeLabel = computed(() => SOURCE_TYPE_LABELS_LONG[String(task.value.sourceType || 'auto')] || task.value.sourceType || '自动判断')
const isSourceRecognitionStage = computed(() => (
  ['asr', 'ocr'].includes(String(task.value.sourceType || ''))
  && ['probing', 'extracting', 'extracting_audio', 'transcribing', 'ocr', 'paused'].includes(String(task.value.step || ''))
))
const modelDisplayText = computed(() => {
  const model = task.value.model || '默认多模态模型'
  if (String(task.value.outputMode || '') === 'original') return '未使用（仅原文）'
  if (isSourceRecognitionStage.value) return `${model}（翻译阶段使用）`
  return model
})
const showTranslationChunkProgress = computed(() => (
  Number(task.value.totalChunks || 0) > 0
  || ['parsing', 'translating', 'exporting', 'done', 'review'].includes(String(task.value.step || ''))
))
const showRecognitionProgress = computed(() => isSourceRecognitionStage.value && !showTranslationChunkProgress.value)

const pageTitle = computed(() => {
  const status = String(task.value?.step || '')
  const progress = Number(task.value?.progress || 0)

  if (status === 'review') return '字幕待核对 - SubX'
  if (status === 'done') return '翻译任务完成 - SubX'
  if (status === 'error') return '翻译任务失败 - SubX'
  if (status === 'cancelled') return '翻译任务已取消 - SubX'
  if (['queued', 'retrying', 'probing', 'extracting', 'extracting_audio', 'transcribing', 'ocr', 'parsing', 'translating', 'exporting'].includes(status)) return `翻译任务进行中 (${progress}%) - SubX`
  return '翻译任务详情 - SubX'
})

useHead(() => ({
  title: pageTitle.value
}))
const taskId = String(route.params.id || '')

const {
  logs,
  currentTextTimestamp,
  connectionState,
  reconnectStatusText,
  formatClock,
  appendLog,
  resetLogs,
  startTaskLogStream,
  stopTaskLogStream,
  closeEventSource
} = useTaskLogStream({ task, taskId, timeZone })

const {
  asrLoading,
  asrError,
  asrRun,
  asrPartial,
  asrSegments,
  asrPartialStatusText,
  loadAsrDetails,
  stopAsrPolling
} = useTaskAsrDetails(task, String(taskId), activeTab)

const {
  showResponses,
  responsesLoading,
  responsesRecords,
  responsesSummary,
  responseDiagnosticsSummary
} = useTaskResponses(task, taskId)

const showDiagnosticsSection = computed(() => !!connectionBanner.value || task.value.step === 'done')
const cancelling = ref(false)
const pausing = ref(false)
const resuming = ref(false)
const pausePending = computed(() => Boolean(task.value.pauseRequested) && task.value.step !== 'paused')
const statusBadgeLabel = computed(() => pausePending.value ? '暂停中（等待当前分段完成）' : '')
const statusBadgeStatus = computed(() => pausePending.value ? 'paused' : String(task.value.step || ''))
watch(() => task.value.step, (next) => {
  if (next === 'paused') {
    task.value.pauseRequested = false
    task.value.pauseRequestedAt = ''
  }
})
const canPauseTask = computed(() => !task.value.pauseRequested && (task.value.sourceType === 'asr' || ['extracting_audio', 'transcribing'].includes(String(task.value.step))) && !['parsing', 'translating', 'exporting', 'review', 'done', 'error', 'cancelled', 'paused'].includes(String(task.value.step)))
const toast = useToast()
const { confirm } = useConfirm()
const reviewDiagnosticsIssues = computed(() => Array.isArray(task.value.reviewDiagnostics?.issues) ? task.value.reviewDiagnostics.issues : [])

function formatTime(value?: string | null) {
  if (!value) return formatClock()
  return formatClockInZone(value, timeZone)
}

const downloadingResult = ref(false)
const downloadingOriginal = ref(false)
const openingReview = ref(false)
let downloadResetTimer: ReturnType<typeof setTimeout> | null = null

function resetDownloadLoading() {
  if (downloadResetTimer) clearTimeout(downloadResetTimer)
  downloadResetTimer = setTimeout(() => {
    downloadingResult.value = false
    downloadingOriginal.value = false
  }, 5000)
}

function downloadSrt() {
  if (downloadingResult.value) return
  downloadingResult.value = true
  resetDownloadLoading()
  window.location.assign(`/api/tasks/${taskId}/download`)
}

function downloadOriginal() {
  if (downloadingOriginal.value) return
  downloadingOriginal.value = true
  resetDownloadLoading()
  window.location.assign(`/api/tasks/${taskId}/download-original`)
}

async function openReviewPage(subtitleId?: string) {
  if (openingReview.value) return
  openingReview.value = true
  try {
    const query = subtitleId ? `?focus=${encodeURIComponent(String(subtitleId))}` : ''
    await navigateTo(`/review/${taskId}${query}`)
  } finally {
    openingReview.value = false
  }
}

async function pauseTask() {
  pausing.value = true
  try {
    const result: any = await $fetch(`/api/tasks/${taskId}/pause`, { method: 'POST' })
    if (result?.pending) {
      task.value.pauseRequested = true
      if (result?.pauseRequestedAt) task.value.pauseRequestedAt = result.pauseRequestedAt
      task.value.stepMessage = '正在暂停，等待当前识别分段完成'
      appendLog({ type: 'info', message: '已请求暂停，将在当前识别分段完成后停止。', timestamp: formatClock(), category: 'system' })
      toast.add({ title: '已发送暂停请求', description: '将在当前识别分段完成后停止。', color: 'warning' })
    } else {
      task.value.step = 'paused'
      task.value.pauseRequested = false
      task.value.pauseRequestedAt = ''
      task.value.stepMessage = '任务已暂停，已完成识别分段已保存'
      task.value.currentText = null
      appendLog({ type: 'info', message: '任务已暂停，已完成识别分段已保存。', timestamp: formatClock(), category: 'system' })
      toast.add({ title: '已暂停', description: '任务已暂停，可稍后继续。', color: 'warning' })
    }
  } catch (e: any) {
    toast.add({ title: '暂停失败', description: e?.data?.message || e?.message || '无法暂停任务', color: 'error' })
  } finally {
    pausing.value = false
  }
}

async function resumeTask() {
  resuming.value = true
  try {
    await $fetch(`/api/tasks/${taskId}/resume`, { method: 'POST' })
    task.value.step = 'queued'
    task.value.pauseRequested = false
    task.value.pauseRequestedAt = ''
    task.value.stepMessage = '正在恢复任务...'
    appendLog({ type: 'info', message: '任务已恢复，将复用已完成的识别分段。', timestamp: formatClock(), category: 'system' })
    toast.add({ title: '已恢复', description: '任务将复用已完成的识别分段继续执行。', color: 'success' })
  } catch (e: any) {
    toast.add({ title: '恢复失败', description: e?.data?.message || e?.message || '无法恢复任务', color: 'error' })
  } finally {
    resuming.value = false
  }
}

async function cancelTask() {
  const confirmed = await confirm({
    title: '取消当前任务？',
    description: '已完成的翻译内容会保留，但任务不会继续执行。',
    confirmLabel: '取消任务',
    cancelLabel: '继续等待',
    color: 'warning'
  })
  if (!confirmed) return
  cancelling.value = true
  try {
    await $fetch(`/api/tasks/${taskId}/cancel`, { method: 'POST' })
    task.value.step = 'cancelled'
    task.value.error = '用户取消任务'
    task.value.currentText = null
    appendLog({ type: 'error', message: '任务已被手动取消', timestamp: formatClock(), category: 'error' })
    closeEventSource()
    toast.add({ title: '取消成功', description: '任务已取消', color: 'success' })
  } catch (error: any) {
    toast.add({ title: '取消失败', description: error?.data?.message || error?.message || '无法取消任务', color: 'error' })
  } finally {
    cancelling.value = false
  }
}

const stepProgressValue = computed(() => Math.max(0, Math.min(100, Number(task.value.stepProgress || 0))))
const showStepProgress = computed(() => ['probing', 'extracting', 'extracting_audio', 'transcribing', 'ocr', 'parsing', 'translating', 'exporting', 'paused'].includes(String(task.value.step || '')))

const statusLabel = computed(() => {
  if (pausePending.value) return '暂停中（等待当前分段完成）'
  switch (task.value.step) {
    case 'queued': return '队列中'
    case 'retrying': return '等待自动重试'
    case 'probing': return '正在分析媒体'
    case 'extracting': return '正在提取字幕'
    case 'extracting_audio': return '正在提取音频'
    case 'transcribing': return '正在语音识别'
    case 'ocr': return '正在 OCR 识别图像字幕'
    case 'parsing': return '正在解析文本分块'
    case 'translating': return 'AI 翻译进行中'
    case 'exporting': return '正在生成输出文件'
    case 'paused': return '任务已暂停'
    case 'cancelled': return '任务已取消'
    case 'done': return '任务圆满完成'
    case 'error': return '任务失败'
    default: return '正在处理...'
  }
})

const connectionBanner = computed(() => {
  if (task.value.step === 'done' || task.value.step === 'error' || task.value.step === 'review' || task.value.step === 'cancelled') {
    return {
      title: '历史记录模式',
      message: '当前展示的是已持久化的任务日志，无需保持实时连接。',
      icon: 'i-lucide-history',
      iconClass: 'text-gray-500 dark:text-gray-400',
      titleClass: 'text-gray-800 dark:text-gray-200',
      textClass: 'text-gray-600 dark:text-gray-400'
    }
  }

  switch (connectionState.value) {
    case 'connecting':
      return {
        title: '正在连接实时进度',
        message: '页面正在与任务实时进度流建立连接。',
        icon: 'i-lucide-loader-2',
        iconClass: 'text-primary-700 animate-spin',
        titleClass: 'text-primary-800 dark:text-primary-300',
        textClass: 'text-primary-700 dark:text-primary-400'
      }
    case 'connected':
      return {
        title: '实时连接正常',
        message: '当前页面正在接收任务执行中的实时进度。',
        icon: 'i-lucide-wifi',
        iconClass: 'text-success-500',
        titleClass: 'font-semibold text-success-700 dark:text-success-300',
        textClass: 'text-success-700 dark:text-success-300'
      }
    case 'reconnecting':
      return {
        title: '实时连接中断，正在重连',
        message: reconnectStatusText.value || '页面会自动重试连接，不影响后台任务继续执行。',
        icon: 'i-lucide-refresh-cw',
        iconClass: 'text-warning-500 animate-spin',
        titleClass: 'font-semibold text-warning-700 dark:text-warning-300',
        textClass: 'text-warning-700 dark:text-warning-300'
      }
    case 'disconnected':
      return {
        title: '实时连接已断开',
        message: '请刷新页面以重新获取最新任务状态。',
        icon: 'i-lucide-unplug',
        iconClass: 'text-error-500',
        titleClass: 'font-semibold text-error-700 dark:text-error-300',
        textClass: 'text-error-700 dark:text-error-300'
      }
    default:
      return null
  }
})

const connectionBannerClass = computed(() => {
  switch (connectionState.value) {
    case 'connecting':
      return 'app-info-info'
    case 'connected':
      return 'app-info-success'
    case 'reconnecting':
      return 'app-info-warning'
    case 'disconnected':
      return 'app-info-error'
    default:
      return 'app-card-muted'
  }
})

const translationModeLabel = computed(() => task.value.translationMode === 'stream' ? '流式' : '非流式')

function normalizeFailureMessage(message?: string | null) {
  return String(message || '').replace(/^!!!\s*/, '').trim()
}

const failureSummary = computed(() => {
  if (task.value.step !== 'error') return null

  const sourceText = normalizeFailureMessage(task.value.error) || normalizeFailureMessage(logs.value.slice().reverse().find(log => log.type === 'error')?.message)
  if (!sourceText) return null

  if (sourceText.includes('[条目缺失]')) {
    return {
      icon: 'i-lucide-list-x',
      title: '翻译返回不完整',
      summary: '模型有响应，但缺少部分字幕条目。系统通常会自动重试缺失条目。',
      typeLabel: '缺少条目',
      detail: sourceText.replace('[条目缺失]', '').trim() || '部分字幕条目未返回'
    }
  }

  if (sourceText.includes('[解析为空]')) {
    return {
      icon: 'i-lucide-file-search',
      title: '返回内容无法解析',
      summary: '模型返回了内容，但格式不符合预期，无法还原成逐条字幕。',
      typeLabel: '解析异常',
      detail: sourceText.replace('[解析为空]', '').trim() || '返回内容为空或格式异常'
    }
  }

  if (sourceText.includes('[疑似拒答]')) {
    return {
      icon: 'i-lucide-shield-alert',
      title: '模型疑似拒答或被拦截',
      summary: '模型可能触发了安全策略，没有返回可用译文。',
      typeLabel: '拒答/拦截',
      detail: sourceText.replace('[疑似拒答]', '').trim() || '未产出可用译文'
    }
  }

  if (sourceText.includes('[无有效译文]')) {
    return {
      icon: 'i-lucide-message-circle-warning',
      title: '返回了内容，但没有有效译文',
      summary: '模型可能输出了原文、空白内容，或输出内容不具备可用翻译价值。',
      typeLabel: '无有效译文',
      detail: sourceText.replace('[无有效译文]', '').trim() || '未检测到有效译文'
    }
  }

  if (/鉴权|api key|unauthorized|authentication/i.test(sourceText)) {
    return {
      icon: 'i-lucide-key-round',
      title: '鉴权配置异常',
      summary: '请优先检查接口密钥、服务商地址与模型配置是否正确。',
      typeLabel: '鉴权失败',
      detail: sourceText
    }
  }

  if (/OCR 最大处理时长|视频时长.*超过 OCR|OCR_MAX_SECONDS/i.test(sourceText)) {
    return {
      icon: 'i-lucide-scan-text',
      title: '视频超出 OCR 处理上限',
      summary: '长视频 OCR 被时长上限拦截。可在「设置 → 图像字幕 OCR → 长视频与超时」调大最大 OCR 时长，或改用语音识别。',
      typeLabel: 'OCR 时长限制',
      detail: sourceText
    }
  }

  if (/OCR 长时间没有进度|OCR 任务超过最长执行时间|OCR 任务超时/i.test(sourceText)) {
    return {
      icon: 'i-lucide-timer-off',
      title: 'OCR 处理超时',
      summary: 'OCR 长时间没有进度或超过总任务上限。可调大无进度超时/总任务上限，或缩短分段时长。',
      typeLabel: 'OCR 超时',
      detail: sourceText
    }
  }

  if (/超时|timeout|timed out/i.test(sourceText)) {
    return {
      icon: 'i-lucide-timer-off',
      title: '请求超时',
      summary: '可能是网络波动、模型响应慢，或当前请求过大。',
      typeLabel: '超时',
      detail: sourceText
    }
  }

  if (/网络|network|fetch failed|econnreset|enotfound/i.test(sourceText)) {
    return {
      icon: 'i-lucide-wifi-off',
      title: '网络连接异常',
      summary: '当前任务未能稳定连接模型服务。',
      typeLabel: '网络异常',
      detail: sourceText
    }
  }

  return {
    icon: 'i-lucide-circle-alert',
    title: '任务执行失败',
    summary: '请先看失败类型与关键细节，再决定是否重试或调整配置。',
    typeLabel: '其他问题',
    detail: sourceText
  }
})

const stepIcon = computed(() => {
  switch (task.value.step) {
    case 'queued': return 'i-lucide-clock'
    case 'retrying': return 'i-lucide-refresh-cw'
    case 'probing': return 'i-lucide-scan-search'
    case 'extracting': return 'i-lucide-scissors'
    case 'extracting_audio': return 'i-lucide-audio-lines'
    case 'transcribing': return 'i-lucide-mic'
    case 'ocr': return 'i-lucide-scan-text'
    case 'parsing': return 'i-lucide-binary'
    case 'translating': return 'i-lucide-brain'
    case 'exporting': return 'i-lucide-file-output'
    case 'paused': return 'i-lucide-pause-circle'
    case 'review': return 'i-lucide-list-checks'
    case 'done': return 'i-lucide-check-circle-2'
    case 'cancelled': return 'i-lucide-ban'
    case 'error': return 'i-lucide-x-circle'
    default: return 'i-lucide-loader-2'
  }
})

onUnmounted(() => {
  stopTaskLogStream()
  if (downloadResetTimer) clearTimeout(downloadResetTimer)
  stopAsrPolling()
})

const isTerminalTask = computed(() => ['done', 'error', 'cancelled', 'review'].includes(String(task.value.step || '')))

async function initializeTaskPage() {
  initialLoading.value = true
  initialLoadError.value = ''
  try {
    const [result, logResult, qualityResult] = await Promise.all([
      $fetch(`/api/tasks/${taskId}`),
      $fetch<{ logs: TaskLogApiRecord[] }>(`/api/tasks/${taskId}/logs`).catch((): { logs: TaskLogApiRecord[] } => ({ logs: [] })),
      $fetch<{ quality: QualityRunSummary | null, threshold: number }>(`/api/tasks/${taskId}/quality`).catch((): { quality: QualityRunSummary | null, threshold: number } => ({ quality: null, threshold: 0.7 }))
    ])
    qualityRun.value = qualityResult?.quality || null
    qualityThreshold.value = Number(qualityResult?.threshold ?? 0.7)
    const initialTask = result?.task
    const historyLogs = logResult?.logs || []

    if (initialTask) {
      task.value = {
        ...task.value,
        step: initialTask.status,
        progress: initialTask.progress || 0,
        stepProgress: initialTask.stepProgress || 0,
        stepMessage: initialTask.stepMessage || '',
        completedChunks: initialTask.completedChunks || 0,
        totalChunks: initialTask.totalChunks || 0,
        error: initialTask.error || null,
        model: initialTask.model,
        targetLanguage: initialTask.targetLanguage,
        outputMode: initialTask.outputMode || 'translated',
        subtitleFormat: initialTask.subtitleFormat || 'srt',
        bilingualLayout: initialTask.bilingualLayout || 'translated_first',
        sourceType: initialTask.sourceType || '',
        sourceLanguage: initialTask.sourceLanguage || '',
        asrConfidence: initialTask.asrConfidence ?? null,
        asrRunId: initialTask.asrRunId ?? null,
        filePath: initialTask.filePath || '',
        rootName: initialTask.rootName || '',
        contentTitle: initialTask.contentTitle || '',
        contentBackground: initialTask.contentBackground || '',
        customInstructions: initialTask.customInstructions || '',
        createdAt: initialTask.createdAt || '',
        updatedAt: initialTask.updatedAt || '',
        startedAt: initialTask.startedAt || '',
        stepStartedAt: initialTask.stepStartedAt || '',
        finishedAt: initialTask.finishedAt || '',
        pausedAt: initialTask.pausedAt || '',
        pausedTotalMs: Number(initialTask.pausedTotalMs || 0),
        queuedAt: initialTask.queuedAt || '',
        waitTotalMs: Number(initialTask.waitTotalMs || 0),
        activeTotalMs: Number(initialTask.activeTotalMs || 0),
        retryWaitTotalMs: Number(initialTask.retryWaitTotalMs || 0),
        attemptStartedAt: initialTask.attemptStartedAt || '',
        sortOrder: initialTask.sortOrder ?? null,
        pauseRequested: Boolean(initialTask.pauseRequested),
        pauseRequestedAt: initialTask.pauseRequestedAt || ''
      }
    }

    if (historyLogs.length > 0) {
      resetLogs(historyLogs.map((log) => ({
        id: Number(log.id) || undefined,
        type: log.level === 'error' ? 'error' : 'info',
        category: log.category || undefined,
        message: log.message,
        timestamp: formatTime(log.createdAt)
      })))
    } else if ((initialTask?.status === 'error' || initialTask?.status === 'cancelled') && initialTask.error) {
      resetLogs([{ type: 'error', message: `任务失败: ${initialTask.error}`, timestamp: formatClock(), category: 'error' }])
      task.value.currentText = null
      connectionState.value = 'history-only'
    } else if (initialTask?.status === 'done' || initialTask?.status === 'cancelled') {
      task.value.currentText = null
      connectionState.value = 'history-only'
    }
  } catch (e: any) {
    clientWarn('Task', 'Unable to fetch initial task state', e)
    initialLoadError.value = e?.data?.message || e?.message || '无法加载任务详情，请检查任务是否存在或稍后重试。'
    task.value.currentText = null
    task.value.stepMessage = ''
    connectionState.value = 'disconnected'
    initialLoading.value = false
    return
  }
  initialLoading.value = false

  startTaskLogStream()
}

async function retryInitialLoad() {
  await initializeTaskPage()
}

onMounted(() => {
  void initializeTaskPage()
})
</script>

<style>
.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 2px; }
</style>
