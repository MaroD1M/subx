<template>
  <AppContainer size="wide" class="app-page-stack">
    <PageHeader
      title="覆盖检查"
      :breadcrumb="[{ label: '首页', icon: 'i-lucide-home', to: '/' }, { label: '覆盖检查', icon: 'i-lucide-list-checks' }]"
    >
      <template #actions>
        <UButton
          :label="coverage?.hasCache ? '重新扫描' : '扫描覆盖'"
          :icon="coverage?.hasCache ? 'i-lucide-refresh-cw' : 'i-lucide-scan-search'"
          size="md"
          color="primary"
          variant="solid"
          :loading="scanning"
          :disabled="!mediaRoots.length || !selectedRootId || scanning"
          @click="scanCoverage"
        />
      </template>
    </PageHeader>

    <div v-if="coverageWarnings.length" class="app-info-banner app-info-warning" role="status">
      <div class="flex min-w-0 items-start gap-2">
        <UIcon name="i-lucide-triangle-alert" class="mt-0.5 h-4 w-4 shrink-0" />
        <div class="min-w-0">
          <p class="font-medium">覆盖检查提示</p>
          <ul class="mt-1 list-disc space-y-0.5 pl-4">
            <li v-for="(warning, index) in coverageWarnings" :key="index" class="break-all">{{ warning }}</li>
          </ul>
        </div>
      </div>
    </div>

    <AppEmptyState
      v-if="!mediaRoots.length"
      icon="i-lucide-library-big"
      title="还没有可检查的媒体库"
      description="先添加并启用媒体库。"
    >
      <template #actions>
        <UButton label="前往媒体库" icon="i-lucide-library-big" color="primary" variant="soft" to="/media-libraries" />
      </template>
    </AppEmptyState>

    <template v-else>
      <div class="app-toolbar-card">
        <div class="app-toolbar-row min-w-0">
          <USelect v-model="selectedRootId" :items="rootItems" class="w-full sm:w-56" aria-label="选择媒体库" />
          <label class="flex items-center gap-2 text-xs font-medium text-gray-600 dark:text-gray-300">
            内嵌字幕
            <USwitch v-model="includeEmbedded" aria-label="包含内嵌字幕" />
          </label>
          <span class="app-meta">目标 {{ targetLanguageLabel(activeTargetLanguage) }}</span>
          <span v-if="loading" class="app-meta inline-flex items-center gap-1.5">
            <UIcon name="i-lucide-loader-2" class="h-3.5 w-3.5 animate-spin" />
            读取缓存
          </span>
          <template v-else-if="coverage?.hasCache">
            <span class="app-pill" :class="cacheStale ? 'app-pill-warning' : 'app-pill-success'">{{ cacheStale ? '缓存过期' : '缓存有效' }}</span>
            <span v-if="coverage.truncated" class="app-pill app-pill-warning">结果截断</span>
            <span class="app-meta">{{ coverage.cachedAt ? formatDate(coverage.cachedAt) : '' }}</span>
          </template>
          <span v-else class="app-pill app-pill-warning">尚未扫描</span>
        </div>
      </div>

      <AppSideDock
        v-if="coverage?.hasCache"
        icon="i-lucide-pie-chart"
        label="覆盖"
        accessible-label="打开覆盖概览"
        panel-id="coverage-overview-panel"
        :expanded="overviewOpen"
        :badge="`${coverageRate}%`"
        @click="overviewOpen = true"
      >
        <template #tooltip>
          <span class="block font-semibold text-gray-800 dark:text-gray-100">覆盖概览</span>
          <span class="mt-0.5 block">已完成 {{ summary.done }} · 缺失 {{ summary.missing }} · 失败 {{ summary.failed }}</span>
        </template>
      </AppSideDock>

      <USlideover v-model:open="overviewOpen" title="覆盖概览" :ui="{ content: 'w-full sm:max-w-xl' }">
        <template #body>
          <div id="coverage-overview-panel" class="space-y-4 p-4">
            <div class="flex items-end justify-between gap-3">
              <div>
                <p class="app-meta">可看覆盖率</p>
                <p class="text-3xl font-semibold tabular-nums text-gray-900 dark:text-gray-100">{{ coverageRate }}%</p>
                <p class="app-meta mt-0.5">字幕 {{ subtitleRate }}% · {{ summary.done + summary.audio }} / {{ coverageTotal }}</p>
              </div>
            </div>
            <div class="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
              <div class="h-full rounded-full bg-success-500 transition-all" :style="{ width: `${coverageRate}%` }" />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <AppStatTile :label="coverageStatusLabel('done', activeTargetLanguage)" :value="summary.done" tone="success" />
              <AppStatTile :label="coverageStatusLabel('audio', activeTargetLanguage)" :value="summary.audio" tone="info" />
              <AppStatTile label="缺失" :value="summary.missing" tone="danger" />
              <AppStatTile label="待核对" :value="summary.review" tone="warning" />
              <AppStatTile label="失败" :value="summary.failed" tone="danger" />
              <AppStatTile label="已忽略" :value="summary.ignored" tone="neutral" />
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" class="app-pill app-pill-missing" :aria-label="`筛选缺失文件 ${summary.missing}`" @click="filterOverviewStatus('missing')">缺失 {{ summary.missing }}</button>
              <button type="button" class="app-pill app-pill-error" :aria-label="`筛选失败文件 ${summary.failed}`" @click="filterOverviewStatus('failed')">失败 {{ summary.failed }}</button>
              <span class="app-pill app-pill-success">字幕 {{ summary.done }}</span>
              <span class="app-pill app-pill-info">音轨 {{ summary.audio }}</span>
              <span class="app-pill app-pill-warning">待核对 {{ summary.review }}</span>
            </div>
            <p v-if="cacheStale" class="text-xs text-warning-600 dark:text-warning-400">媒体库已变化，建议重新扫描。</p>
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 text-xs dark:border-gray-800">
              <span class="app-meta">{{ coverage?.cachedAt ? `缓存于 ${formatDate(coverage.cachedAt)}` : '缓存时间未知' }}</span>
              <UButton label="重新扫描" icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="soft" :loading="scanning" @click="overviewOpen = false; scanCoverage()" />
            </div>
          </div>
        </template>
      </USlideover>

      <CoverageAutoFillPanel
        v-model:root-id="selectedRootId"
        :roots="mediaRoots"
        :target-language="targetLanguage"
        @completed="loadCoverage()"
      />

      <div v-if="error && coverage" class="app-info-banner app-info-error flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex min-w-0 items-start gap-2">
          <UIcon name="i-lucide-circle-alert" class="mt-0.5 h-4 w-4 shrink-0" />
          <div class="min-w-0">
            <p class="font-medium">覆盖操作失败</p>
            <p class="mt-0.5 break-all opacity-80">{{ error }}</p>
          </div>
        </div>
        <div class="flex shrink-0 flex-wrap gap-2">
          <UButton label="重新加载缓存" icon="i-lucide-refresh-cw" size="sm" color="neutral" variant="soft" :loading="loading" @click="loadCoverage" />
          <UButton label="重试扫描" icon="i-lucide-scan-search" size="sm" color="primary" variant="soft" :loading="scanning" @click="scanCoverage" />
        </div>
      </div>

      <AppEmptyState v-if="error && !coverage" icon="i-lucide-circle-alert" title="加载覆盖情况失败" :description="error" tone="error">
        <template #actions>
          <UButton label="重新加载缓存" icon="i-lucide-refresh-cw" size="sm" color="neutral" variant="soft" :loading="loading" @click="loadCoverage" />
          <UButton label="扫描覆盖" icon="i-lucide-scan-search" size="sm" color="primary" variant="soft" :loading="scanning" @click="scanCoverage" />
        </template>
      </AppEmptyState>

      <div v-else-if="loading && !coverage" class="app-empty">
        <UIcon name="i-lucide-loader-2" class="mx-auto h-6 w-6 animate-spin text-primary-500" />
        <p class="app-caption mt-2">正在读取覆盖缓存...</p>
      </div>

      <AppEmptyState
        v-else-if="!coverage?.hasCache"
        icon="i-lucide-scan-search"
        title="尚未扫描当前媒体库"
        description="扫描后生成字幕覆盖结果。"
      >
        <template #actions>
          <UButton
            label="扫描覆盖"
            icon="i-lucide-scan-search"
            color="primary"
            variant="solid"
            :loading="scanning"
            :disabled="scanning"
            @click="scanCoverage"
          />
        </template>
      </AppEmptyState>

      <template v-else>
        <section class="app-toolbar-card space-y-2">
          <div class="app-toolbar">
            <div class="flex flex-wrap gap-1.5" role="group" aria-label="状态筛选">
              <UButton
                v-for="tab in statusTabs"
                :key="tab.value"
                :label="String(tab.count)"
                :icon="tab.icon"
                :title="`${tab.label} ${tab.count}`"
                :aria-label="`${tab.label} ${tab.count}`"
                size="xs"
                :color="statusFilter === tab.value ? 'primary' : 'neutral'"
                :variant="statusFilter === tab.value ? 'soft' : 'ghost'"
                :aria-pressed="statusFilter === tab.value"
                aria-controls="coverage-file-groups"
                @click="statusFilter = tab.value"
              />
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <UInput
                v-model="searchQuery"
                icon="i-lucide-search"
                size="sm"
                placeholder="搜索文件名、路径或系列"
                class="w-full sm:w-64"
                aria-label="搜索文件"
              />
              <UButton
                v-if="(searchQuery || statusFilter !== 'all') && visibleGroups.length"
                label="清空筛选"
                icon="i-lucide-filter-x"
                size="sm"
                color="neutral"
                variant="ghost"
                @click="clearFilters"
              />
              <UButton
                icon="i-lucide-eye-off"
                size="sm"
                color="neutral"
                variant="soft"
                title="忽略管理"
                aria-label="忽略管理"
                @click="openIgnoreDrawer"
              />
            </div>
          </div>
          <div v-if="coverage?.truncated" class="app-info-banner app-info-warning">
            扫描结果较多，当前只展示部分文件。请重新扫描重试，或缩小媒体库范围后再检查。
          </div>
        </section>

        <section v-if="coverage.files.length" class="app-toolbar-card space-y-2.5">
          <div class="flex flex-wrap items-end justify-between gap-2">
            <div class="flex items-end gap-3">
              <div>
                <p class="app-meta">可看覆盖</p>
                <p class="text-2xl font-semibold leading-none tabular-nums text-gray-900 dark:text-gray-100">{{ coverageRate }}%</p>
              </div>
              <div class="border-l border-gray-200 pl-3 dark:border-gray-800">
                <p class="app-meta">字幕覆盖</p>
                <p class="text-lg font-semibold leading-none tabular-nums text-gray-700 dark:text-gray-300">{{ subtitleRate }}%</p>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span v-for="segment in coverageSegments" :key="segment.key" class="inline-flex items-center gap-1" :class="segment.textClass" :title="`${segment.label} ${segment.count}`">
                <UIcon :name="segment.icon" class="h-3.5 w-3.5 shrink-0" />
                <span class="tabular-nums">{{ segment.count }}</span>
              </span>
            </div>
          </div>
          <div class="flex h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800" role="img" :aria-label="`可看覆盖 ${coverageRate}%，字幕覆盖 ${subtitleRate}%`">
            <div
              v-for="segment in coverageSegments"
              :key="`bar-${segment.key}`"
              class="h-full transition-all"
              :class="segment.barClass"
              :style="{ width: `${segment.percent}%` }"
              :title="`${segment.label} ${segment.count}`"
            />
          </div>
        </section>

        <AppEmptyState
          v-if="!coverage.files.length"
          icon="i-lucide-file-search"
          title="当前媒体库未找到视频文件"
          description="请确认路径挂载正确，或重新扫描后重试。"
        >
          <template #actions>
            <UButton label="重新扫描" icon="i-lucide-refresh-cw" size="sm" color="neutral" variant="soft" :loading="scanning" @click="scanCoverage" />
          </template>
        </AppEmptyState>

        <template v-else>
          <div v-if="processableFiles.length" class="app-toolbar-card">
            <div class="flex flex-wrap items-center gap-2">
              <UIcon name="i-lucide-mouse-pointer-click" class="h-4 w-4 shrink-0 text-primary-500" />
              <span class="app-pill app-pill-primary">已选 {{ selectedProcessableFiles.length }} / {{ processableFiles.length }}</span>
              <span class="app-meta">个可处理文件</span>
              <UButton
                :label="allProcessableSelected ? '取消全选' : '全选可处理'"
                :icon="allProcessableSelected ? 'i-lucide-square-x' : 'i-lucide-check-square'"
                size="xs"
                color="neutral"
                variant="soft"
                @click="toggleSelectAllProcessable"
              />
              <UButton
                v-if="selectedProcessableFiles.length"
                label="清空选择"
                icon="i-lucide-x"
                size="xs"
                color="neutral"
                variant="ghost"
                @click="clearSelection"
              />
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <UButton
                v-if="selectedMissingFiles.length"
                label="忽略选中缺失"
                icon="i-lucide-eye-off"
                color="neutral"
                variant="soft"
                size="sm"
                :loading="ignoring"
                :disabled="ignoring"
                @click="ignoreSelectedMissing"
              />
              <UButton
                :label="translateActionLabel"
                icon="i-lucide-languages"
                color="primary"
                variant="solid"
                size="sm"
                :loading="submitting"
                :disabled="!selectedProcessableFiles.length || submitting"
                @click="translateSelectedMissing"
              />
            </div>
          </div>

          <AppEmptyState
            v-if="!visibleGroups.length"
            id="coverage-file-groups"
            icon="i-lucide-search-x"
            title="当前筛选下没有匹配的文件"
            description="调整搜索或状态筛选后再试。"
          >
            <template #actions>
              <UButton label="清空筛选" size="xs" color="neutral" variant="soft" @click="clearFilters" />
            </template>
          </AppEmptyState>

          <div v-else id="coverage-file-groups" class="app-card divide-y divide-gray-100 overflow-hidden dark:divide-gray-800">
            <section v-for="group in visibleGroups" :key="group.key">
              <button
                type="button"
                class="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-gray-50/80 dark:hover:bg-gray-900/40 sm:px-4"
                :aria-expanded="isGroupExpanded(group.key)"
                @click="toggleGroup(group.key)"
              >
                <UIcon
                  :name="isGroupExpanded(group.key) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                  class="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500"
                />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p class="min-w-0 break-all text-sm font-semibold text-gray-900 dark:text-white">{{ group.title }}</p>
                    <span class="app-meta">本页 {{ group.files.length }} 个<template v-if="group.totalCount > group.files.length"> · 共 {{ group.totalCount }} 个</template></span>
                    <span v-if="group.missingCount" class="app-pill app-pill-error">缺失 {{ group.missingCount }}</span>
                    <span v-if="group.audioCount" class="app-pill app-pill-info">音轨 {{ group.audioCount }}</span>
                    <span v-if="group.reviewCount" class="app-pill app-pill-warning">待核对 {{ group.reviewCount }}</span>
                    <span v-if="group.failedCount" class="app-pill app-pill-error">失败 {{ group.failedCount }}</span>
                  </div>
                  <div class="mt-1 flex items-center gap-2">
                    <div class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800 sm:max-w-48">
                      <div class="h-full rounded-full bg-success-500 transition-all" :style="{ width: `${groupCompletionRate(group)}%` }" />
                    </div>
                    <span class="app-meta shrink-0 tabular-nums">可看 {{ group.doneCount + group.audioCount }}/{{ group.files.length - group.ignoredCount }}</span>
                  </div>
                </div>
              </button>

              <div v-if="isGroupExpanded(group.key)" class="divide-y divide-gray-100 dark:divide-gray-800">
                <div
                  v-for="file in group.files"
                  :key="fileKey(file)"
                  class="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-start sm:gap-3 sm:px-4"
                >
                  <div class="flex min-w-0 flex-1 items-start gap-2.5">
                    <UCheckbox
                      v-if="isProcessable(file)"
                      :model-value="isSelected(file)"
                      :aria-label="`选择${statusMeta(file.status).label}文件 ${file.name}`"
                      class="mt-0.5 shrink-0"
                      @update:model-value="toggleFileSelection(file)"
                    />
                    <UIcon
                      v-else
                      :name="statusMeta(file.status).icon"
                      class="mt-0.5 h-4 w-4 shrink-0"
                      :class="statusMeta(file.status).iconClass"
                    />

                    <div class="min-w-0 flex-1 space-y-0.5">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <p class="min-w-0 break-all text-sm font-medium text-gray-800 dark:text-gray-100">{{ file.name }}</p>
                        <span class="app-pill" :class="statusPillClass(file.status)">{{ statusMeta(file.status).label }}</span>
                      </div>
                      <p class="app-meta break-all font-mono">{{ file.path }}</p>
                      <p v-if="file.status === 'ignored'" class="app-meta">
                        已忽略<template v-if="file.ignoreReason">：{{ file.ignoreReason }}</template>
                      </p>
                      <p v-if="file.subtitleSource || file.subtitlePath" class="flex min-w-0 items-start gap-1.5 text-xs leading-5 text-success-700 dark:text-success-300">
                        <UIcon
                          :name="file.subtitleSource === 'embedded' ? 'i-lucide-box' : 'i-lucide-file-check-2'"
                          class="mt-0.5 h-3.5 w-3.5 shrink-0"
                        />
                        <span class="min-w-0 break-all">{{ subtitleSourceLabel(file) }}</span>
                      </p>
                      <p v-else-if="file.audioLanguage" class="flex min-w-0 items-start gap-1.5 text-xs leading-5 text-info-700 dark:text-info-300">
                        <UIcon name="i-lucide-audio-lines" class="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span class="min-w-0 break-all">{{ audioSourceLabel(file) }}</span>
                      </p>
                      <p v-if="file.updatedAt" class="app-meta">更新于 {{ formatDate(file.updatedAt) }}</p>
                    </div>
                  </div>

                  <div class="flex w-full min-w-0 flex-wrap items-center gap-2 pl-7 sm:w-auto sm:justify-end sm:pl-0">
                    <UButton
                      v-if="file.status === 'missing'"
                      icon="i-lucide-eye-off"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      title="忽略此版本"
                      aria-label="忽略此版本"
                      :loading="ignoring"
                      @click="ignoreFile(file)"
                    />
                    <UButton
                      v-if="file.status === 'missing' && file.episodeKey"
                      icon="i-lucide-layers"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      title="忽略同集缺失"
                      aria-label="忽略同集缺失"
                      :loading="ignoring"
                      @click="ignoreEpisodeMissing(file)"
                    />
                    <UButton
                      v-if="file.status === 'ignored'"
                      icon="i-lucide-eye"
                      size="xs"
                      color="neutral"
                      variant="soft"
                      title="取消忽略"
                      aria-label="取消忽略"
                      :loading="unignoring"
                      @click="unignoreFile(file)"
                    />
                    <UButton
                      v-if="file.taskId"
                      icon="i-lucide-arrow-up-right"
                      size="xs"
                      color="neutral"
                      variant="soft"
                      title="查看任务"
                      aria-label="查看任务"
                      :to="`/task/${file.taskId}`"
                    />
                  </div>
                </div>
              </div>
            </section>
            <AppPagination
              v-model:page="page"
              v-model:page-size="pageSize"
              :total-pages="totalPages"
              :total="filteredFiles.length"
              class="px-3 py-2 sm:px-4"
            >
              <template #summary>共 {{ filteredFiles.length }} 个文件 · 第 {{ page }} / {{ totalPages }} 页</template>
            </AppPagination>
          </div>
        </template>
      </template>
    </template>

    <USlideover
      v-model:open="ignoresOpen"
      title="忽略管理"
      description="忽略只影响覆盖提示和自动补齐，不会删除文件。"
      :ui="{ content: 'w-full sm:max-w-2xl' }"
    >
      <template #body>
        <div class="space-y-3 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p v-if="ignoresError" class="app-meta text-error-600 dark:text-error-400">忽略记录加载失败</p>
            <p v-else class="app-meta">当前媒体库共 {{ ignoreItems.length }} 条忽略记录</p>
            <UButton label="刷新" icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="ghost" :loading="ignoresLoading" @click="loadIgnores" />
          </div>
          <div v-if="ignoresLoading && !ignoreItems.length" class="app-empty text-sm text-gray-500 dark:text-gray-400">
            <UIcon name="i-lucide-loader-2" class="mx-auto h-5 w-5 animate-spin text-primary-500" />
            <p class="mt-2">正在加载忽略记录...</p>
          </div>
          <div v-else-if="ignoresError" class="app-info-banner app-info-error flex-col items-stretch gap-2" role="alert">
            <div class="min-w-0">
              <p class="font-medium">读取忽略记录失败</p>
              <p class="mt-0.5 break-all opacity-80">{{ ignoresError }}</p>
            </div>
            <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="ignoresLoading" @click="loadIgnores" />
          </div>
          <div v-else-if="ignoreItems.length" class="app-card divide-y divide-gray-100 dark:divide-gray-800">
            <div v-for="item in ignoreItems" :key="`${item.targetLanguage}:${item.path}`" class="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between">
              <div class="min-w-0 space-y-0.5">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="app-pill app-pill-neutral">{{ item.targetLanguage === '*' ? '全部语言' : item.targetLanguage }}</span>
                  <p class="min-w-0 break-all text-sm font-medium text-gray-800 dark:text-gray-100">{{ item.path }}</p>
                </div>
                <p v-if="item.reason" class="app-meta break-all">原因：{{ item.reason }}</p>
                <p v-if="item.createdAt" class="app-meta">忽略于 {{ formatDate(item.createdAt) }}</p>
              </div>
              <UButton
                label="取消忽略"
                icon="i-lucide-eye"
                size="xs"
                color="neutral"
                variant="soft"
                :loading="unignoring"
                @click="unignoreItem(item)"
              />
            </div>
          </div>
          <AppEmptyState
            v-else
            icon="i-lucide-eye"
            title="当前媒体库还没有忽略记录"
            class="py-8"
          />
          <div v-if="ignoreItems.length && !ignoresError" class="flex justify-end">
            <UButton label="清空全部忽略" icon="i-lucide-trash-2" size="xs" color="error" variant="soft" :loading="unignoring" @click="unignoreAll" />
          </div>
        </div>
      </template>
    </USlideover>

    <CoverageTranslateDialog
      v-model:open="translateDialogOpen"
      :files="selectedProcessableFiles"
      :config="config"
      :target-language="activeTargetLanguage"
      :submitting="submitting"
      @submit="submitTranslateSelection"
    />
  </AppContainer>
</template>

<script setup lang="ts">
import { LANGUAGE_OPTIONS } from '~~/shared/languages'
import { formatDateTime } from '~~/shared/time'
import { chunkCoverageIgnoreFiles, type CoverageTranslatePayload } from '~~/shared/coverageTranslate'
import {
  coverageStatusIcon,
  coverageStatusIconClass,
  coverageStatusLabel,
  coverageStatusPillClass,
  coverageStatusRank,
  coverageSubtitleRate,
  coverageWatchableRate,
  isCoverageProcessable,
  isChineseLanguage,
  type CoverageStatus,
  type CoverageSummary
} from '~~/shared/coverageStatus'

useHead({
  title: '覆盖检查 - SubX'
})

interface CoverageFile {
  path: string
  name: string
  rootId: string
  seriesKey: string
  seriesTitle: string
  status: CoverageStatus
  targetLanguage: string
  taskId?: string
  taskStatus?: string
  subtitlePath?: string
  subtitleSource?: 'sidecar' | 'embedded'
  matchedLanguage?: string
  subtitleMatchSource?: 'tag' | 'content' | 'generic'
  embeddedTrackTitle?: string
  audioLanguage?: string
  audioTrackTitle?: string
  updatedAt?: string
  ignored?: boolean
  ignoreReason?: string
  ignoredAt?: string
  episodeKey?: string
}

interface CoverageSeries {
  seriesKey: string
  seriesTitle: string
  files: CoverageFile[]
}

interface CoverageResponse {
  rootId: string
  rootName: string
  targetLanguage: string
  includeEmbedded?: boolean
  scanned: number
  truncated: boolean
  cachedAt?: string | null
  hasCache: boolean
  warnings?: string[] | string
  summary: CoverageSummary
  series: CoverageSeries[]
  files: CoverageFile[]
}

interface CoverageGroup {
  key: string
  title: string
  files: CoverageFile[]
  totalCount: number
  missingCount: number
  audioCount: number
  reviewCount: number
  failedCount: number
  doneCount: number
  processingCount: number
  ignoredCount: number
}

const toast = useToast()
const { confirm } = useConfirm()
const timeZone = useTimeZone()
const { data: configData } = await useAppConfigData()

const config = computed<any>(() => configData.value || {})
const mediaRoots = computed<any[]>(() => {
  const roots = Array.isArray(config.value?.mediaRoots) ? config.value.mediaRoots : []
  return roots.filter((root: any) => root?.enabled !== false && root?.id)
})
const rootItems = computed(() => mediaRoots.value.map((root: any) => ({
  label: root.name || root.path || String(root.id),
  value: String(root.id)
})))

const selectedRootId = ref('')
const targetLanguage = computed(() => String(config.value?.targetLanguage || 'zh-CN'))

const coverage = ref<CoverageResponse | null>(null)
const activeTargetLanguage = computed(() => coverage.value?.targetLanguage || targetLanguage.value)
const cacheStale = computed(() => {
  if (!coverage.value?.hasCache || !coverage.value.cachedAt) return false
  const cachedAt = new Date(coverage.value.cachedAt).getTime()
  if (!Number.isFinite(cachedAt)) return false
  return Date.now() - cachedAt > 24 * 60 * 60 * 1000
})
const loading = ref(false)
const scanning = ref(false)
const submitting = ref(false)
const translateDialogOpen = ref(false)
const ignoring = ref(false)
const unignoring = ref(false)
const ignoresOpen = ref(false)
const ignoresLoading = ref(false)
const ignoreItems = ref<CoverageIgnoreItem[]>([])
const includeEmbedded = ref(true)
const error = ref('')
const ignoresError = ref('')
const statusFilter = ref<'all' | CoverageStatus>('all')
const searchQuery = ref('')
const searchQueryDebounced = ref('')
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null
watch(searchQuery, (value) => {
  if (value === searchQueryDebounced.value) {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
    searchDebounceTimer = null
    return
  }
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  searchDebounceTimer = setTimeout(() => {
    searchQueryDebounced.value = value
    searchDebounceTimer = null
  }, 280)
})
const page = ref(1)
const pageSize = ref(20)
const selectedKeys = ref<Set<string>>(new Set())
const expandedKeys = ref<Set<string>>(new Set())
const overviewOpen = ref(false)
let readyForCoverage = false
let requestSerial = 0

watch(mediaRoots, (roots) => {
  if (!roots.length) return
  if (!roots.some((root: any) => String(root.id) === selectedRootId.value)) {
    selectedRootId.value = String(roots[0]!.id)
  }
}, { immediate: true })

watch(selectedRootId, () => {
  clearSelection()
  expandedKeys.value = new Set()
  coverage.value = null
  error.value = ''
  ignoresError.value = ''
  ignoreItems.value = []
  page.value = 1
  if (!readyForCoverage) return
  if (selectedRootId.value) void loadCoverage()
})

watch(includeEmbedded, () => {
  page.value = 1
  if (!readyForCoverage) return
  void loadCoverage()
})

watch(statusFilter, () => {
  page.value = 1
  if (!coverage.value?.hasCache) return
  if (!searchQueryDebounced.value.trim() && statusFilter.value === 'all') return
  expandActiveGroups()
})

watch(searchQueryDebounced, () => {
  page.value = 1
  if (!coverage.value?.hasCache) return
  if (!searchQueryDebounced.value.trim() && statusFilter.value === 'all') return
  expandActiveGroups()
})

onBeforeUnmount(() => {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  searchDebounceTimer = null
})

watch(pageSize, () => { page.value = 1 })
watch(page, () => {
  resetGroupExpansion()
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
})

onMounted(() => {
  readyForCoverage = true
  if (selectedRootId.value) void loadCoverage()
})

const summary = computed<CoverageSummary>(() => {
  const raw = coverage.value?.summary
  return {
    total: Number(raw?.total || 0),
    done: Number(raw?.done || 0),
    audio: Number(raw?.audio || 0),
    review: Number(raw?.review || 0),
    processing: Number(raw?.processing || 0),
    failed: Number(raw?.failed || 0),
    missing: Number(raw?.missing || 0),
    ignored: Number(raw?.ignored || 0)
  }
})

const coverageTotal = computed(() => Math.max(0, summary.value.total - summary.value.ignored))
const coverageRate = computed(() => coverageWatchableRate(summary.value))
const subtitleRate = computed(() => coverageSubtitleRate(summary.value))

function filterOverviewStatus(status: 'missing' | 'failed') {
  statusFilter.value = status
  overviewOpen.value = false
}
const coverageWarnings = computed<string[]>(() => {
  const raw = coverage.value?.warnings
  if (Array.isArray(raw)) return raw.map(item => String(item || '').trim()).filter(Boolean)
  if (typeof raw === 'string' && raw.trim()) return [raw.trim()]
  return []
})

const coverageSegments = computed(() => {
  const total = Math.max(1, summary.value.total)
  const items = [
    { key: 'done', count: summary.value.done, barClass: 'bg-success-500', textClass: 'text-success-600 dark:text-success-400' },
    { key: 'audio', count: summary.value.audio, barClass: 'bg-info-500', textClass: 'text-info-600 dark:text-info-400' },
    { key: 'missing', count: summary.value.missing, barClass: 'bg-warning-500', textClass: 'text-warning-600 dark:text-warning-400' },
    { key: 'failed', count: summary.value.failed, barClass: 'bg-error-500', textClass: 'text-error-600 dark:text-error-400' },
    { key: 'review', count: summary.value.review, barClass: 'bg-warning-400', textClass: 'text-warning-600 dark:text-warning-400' },
    { key: 'processing', count: summary.value.processing, barClass: 'bg-primary-500', textClass: 'text-primary-600 dark:text-primary-400' },
    { key: 'ignored', count: summary.value.ignored, barClass: 'bg-gray-300 dark:bg-gray-600', textClass: 'text-gray-500 dark:text-gray-400' }
  ]
  return items.filter(item => item.count > 0).map(item => ({
    ...item,
    label: coverageStatusLabel(item.key as CoverageStatus, activeTargetLanguage.value),
    icon: coverageStatusIcon(item.key as CoverageStatus),
    percent: Math.round((item.count / total) * 100)
  }))
})

const statusTabs = computed(() => [
  { value: 'all' as const, label: '全部', icon: 'i-lucide-layout-grid', count: summary.value.total },
  { value: 'missing' as const, label: '缺失', icon: coverageStatusIcon('missing'), count: summary.value.missing },
  { value: 'audio' as const, label: coverageStatusLabel('audio', activeTargetLanguage.value), icon: coverageStatusIcon('audio'), count: summary.value.audio },
  { value: 'review' as const, label: '待核对', icon: coverageStatusIcon('review'), count: summary.value.review },
  { value: 'processing' as const, label: '处理中', icon: coverageStatusIcon('processing'), count: summary.value.processing },
  { value: 'failed' as const, label: '失败', icon: coverageStatusIcon('failed'), count: summary.value.failed },
  { value: 'ignored' as const, label: '已忽略', icon: coverageStatusIcon('ignored'), count: summary.value.ignored },
  { value: 'done' as const, label: coverageStatusLabel('done', activeTargetLanguage.value), icon: coverageStatusIcon('done'), count: summary.value.done }
])

const seriesTitles = computed(() => {
  const map = new Map<string, string>()
  for (const series of coverage.value?.series || []) {
    if (series.seriesKey) map.set(series.seriesKey, series.seriesTitle || series.seriesKey)
  }
  return map
})

const filteredFiles = computed(() => {
  const keyword = searchQueryDebounced.value.trim().toLowerCase()
  return (coverage.value?.files || [])
    .filter((file) => {
      if (statusFilter.value !== 'all' && file.status !== statusFilter.value) return false
      if (!keyword) return true
      const seriesTitle = file.seriesTitle || seriesTitles.value.get(file.seriesKey) || ''
      const haystack = `${file.name || ''} ${file.path || ''} ${seriesTitle} ${file.seriesKey || ''}`.toLowerCase()
      return haystack.includes(keyword)
    })
    .sort((a, b) => (
      coverageStatusRank(a.status) - coverageStatusRank(b.status)
      || String(a.seriesTitle || '').localeCompare(String(b.seriesTitle || ''), 'zh-CN')
      || a.path.localeCompare(b.path, 'zh-CN')
    ))
})

type CoverageGroupStats = Omit<CoverageGroup, 'key' | 'files'>

const filteredGroupStats = computed(() => {
  const stats = new Map<string, CoverageGroupStats>()
  for (const file of filteredFiles.value) {
    const key = file.seriesKey || '__ungrouped__'
    let group = stats.get(key)
    if (!group) {
      group = {
        title: seriesTitles.value.get(key) || file.seriesTitle || file.seriesKey || '未分组文件',
        totalCount: 0,
        missingCount: 0,
        audioCount: 0,
        reviewCount: 0,
        failedCount: 0,
        doneCount: 0,
        processingCount: 0,
        ignoredCount: 0
      }
      stats.set(key, group)
    }
    group.totalCount += 1
    if (file.status === 'missing') group.missingCount += 1
    else if (file.status === 'audio') group.audioCount += 1
    else if (file.status === 'review') group.reviewCount += 1
    else if (file.status === 'failed') group.failedCount += 1
    else if (file.status === 'done') group.doneCount += 1
    else if (file.status === 'processing') group.processingCount += 1
    else if (file.status === 'ignored') group.ignoredCount += 1
  }
  return stats
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredFiles.value.length / pageSize.value)))
const pagedFiles = computed(() => {
  const start = (page.value - 1) * pageSize.value
  return filteredFiles.value.slice(start, start + pageSize.value)
})

const visibleGroups = computed<CoverageGroup[]>(() => {
  const groups = new Map<string, CoverageGroup>()
  for (const file of pagedFiles.value) {
    const key = file.seriesKey || '__ungrouped__'
    let group = groups.get(key)
    if (!group) {
      const stats = filteredGroupStats.value.get(key)
      group = {
        key,
        title: stats?.title || file.seriesTitle || file.seriesKey || '未分组文件',
        files: [],
        totalCount: stats?.totalCount || 0,
        missingCount: stats?.missingCount || 0,
        audioCount: stats?.audioCount || 0,
        reviewCount: stats?.reviewCount || 0,
        failedCount: stats?.failedCount || 0,
        doneCount: stats?.doneCount || 0,
        processingCount: stats?.processingCount || 0,
        ignoredCount: stats?.ignoredCount || 0
      }
      groups.set(key, group)
    }
    group.files.push(file)
  }
  return Array.from(groups.values()).sort((a, b) => {
    const priority = (group: CoverageGroup) => {
      if (group.missingCount > 0) return 0
      if (group.failedCount > 0) return 1
      if (group.reviewCount > 0) return 2
      if (group.processingCount > 0) return 3
      if (group.audioCount > 0) return 4
      if (group.doneCount > 0) return 5
      return 6
    }
    const diff = priority(a) - priority(b)
    return diff || a.title.localeCompare(b.title, 'zh-CN')
  })
})

watch(totalPages, (total) => {
  if (page.value > total) page.value = total
})

const processableFiles = computed(() => (coverage.value?.files || []).filter(isProcessable))
const selectedProcessableFiles = computed(() => processableFiles.value.filter(file => selectedKeys.value.has(fileKey(file))))
const selectedMissingFiles = computed(() => selectedProcessableFiles.value.filter(file => file.status === 'missing'))
const selectedFailedCount = computed(() => selectedProcessableFiles.value.filter(file => file.status === 'failed').length)
const allProcessableSelected = computed(() => processableFiles.value.length > 0 && selectedProcessableFiles.value.length === processableFiles.value.length)
const translateActionLabel = computed(() => {
  if (!selectedProcessableFiles.value.length) return '翻译选中缺失'
  if (selectedFailedCount.value && !selectedMissingFiles.value.length) return '重试选中失败'
  if (selectedFailedCount.value && selectedMissingFiles.value.length) return '翻译选中（缺失+失败）'
  return '翻译选中缺失'
})

function isProcessable(file: CoverageFile) {
  return isCoverageProcessable(file.status)
}

function fileKey(file: CoverageFile) {
  return `${file.rootId || selectedRootId.value}:${file.path}`
}

function statusMeta(status: CoverageStatus) {
  return {
    label: coverageStatusLabel(status, activeTargetLanguage.value),
    icon: coverageStatusIcon(status),
    iconClass: coverageStatusIconClass(status)
  }
}

function statusPillClass(status: CoverageStatus) {
  return coverageStatusPillClass(status)
}

function targetLanguageLabel(value: string) {
  return LANGUAGE_OPTIONS.find(option => option.value === value)?.label || value || '自动'
}

function languageVariantLabel(value?: string) {
  if (!value) return ''
  if (value === 'zh') return isChineseLanguage(activeTargetLanguage.value) ? '中文' : value
  if (value === 'zh-CN') return isChineseLanguage(activeTargetLanguage.value) ? '中文 · 简体' : value
  if (value === 'zh-TW') return isChineseLanguage(activeTargetLanguage.value) ? '中文 · 繁体' : value
  if (value === 'zh-yue') return isChineseLanguage(activeTargetLanguage.value) ? '中文 · 粤语' : value
  return value
}

function subtitleSourceLabel(file: CoverageFile) {
  const language = languageVariantLabel(file.matchedLanguage)
  if (file.subtitleSource === 'embedded') {
    const title = file.embeddedTrackTitle && file.embeddedTrackTitle !== file.matchedLanguage
      ? ` · ${file.embeddedTrackTitle}`
      : ''
    return `内嵌${language ? ` ${language}` : ''}${title}`.trim()
  }
  if (!file.subtitlePath) return ''
  return `外挂${language ? ` ${language}` : ''} · ${file.subtitlePath}`.trim()
}

function audioSourceLabel(file: CoverageFile) {
  const language = languageVariantLabel(file.audioLanguage)
  const title = file.audioTrackTitle && file.audioTrackTitle !== file.audioLanguage
    ? ` · ${file.audioTrackTitle}`
    : ''
  return `音轨${language ? ` ${language}` : ''}${title}`.trim()
}

function formatDate(value: unknown) {
  return formatDateTime(value, timeZone)
}

function groupCompletionRate(group: CoverageGroup) {
  const total = Math.max(0, group.totalCount - group.ignoredCount)
  return total ? Math.round(((group.doneCount + group.audioCount) / total) * 100) : 0
}

function expandActiveGroups() {
  const next = new Set(expandedKeys.value)
  for (const group of visibleGroups.value) next.add(group.key)
  expandedKeys.value = next
}

function clearFilters() {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  searchDebounceTimer = null
  statusFilter.value = 'all'
  searchQuery.value = ''
  searchQueryDebounced.value = ''
  page.value = 1
  resetGroupExpansion()
}

function clearSelection() {
  selectedKeys.value = new Set()
}

function isGroupExpanded(key: string) {
  return expandedKeys.value.has(key)
}

function toggleGroup(key: string) {
  const next = new Set(expandedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expandedKeys.value = next
}

function resetGroupExpansion() {
  const next = new Set<string>()
  for (const group of visibleGroups.value) {
    if (group.missingCount > 0 || group.failedCount > 0 || group.reviewCount > 0) next.add(group.key)
  }
  if (searchQueryDebounced.value.trim() || statusFilter.value !== 'all') {
    for (const group of visibleGroups.value) next.add(group.key)
  }
  expandedKeys.value = next
}

function isSelected(file: CoverageFile) {
  return selectedKeys.value.has(fileKey(file))
}

function toggleFileSelection(file: CoverageFile) {
  const next = new Set(selectedKeys.value)
  const key = fileKey(file)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}

function toggleSelectAllProcessable() {
  if (allProcessableSelected.value) {
    clearSelection()
    return
  }
  selectedKeys.value = new Set(processableFiles.value.map(file => fileKey(file)))
}

function pruneSelection() {
  const available = new Set(processableFiles.value.map(file => fileKey(file)))
  const next = new Set<string>()
  for (const key of selectedKeys.value) {
    if (available.has(key)) next.add(key)
  }
  selectedKeys.value = next
}

interface CoverageIgnoreItem {
  rootId: string
  targetLanguage: string
  path: string
  reason?: string
  source?: string
  createdAt?: string
  updatedAt?: string
}

async function loadIgnores() {
  if (!selectedRootId.value) return
  ignoresLoading.value = true
  ignoresError.value = ''
  try {
    const result = await $fetch<{ items?: CoverageIgnoreItem[] }>('/api/library/coverage/ignores', {
      query: { rootId: selectedRootId.value }
    })
    ignoreItems.value = Array.isArray(result?.items) ? result.items : []
  } catch (e: any) {
    ignoresError.value = e?.data?.message || e?.message || '无法读取忽略记录'
    toast.add({ title: '读取忽略记录失败', description: ignoresError.value, color: 'error' })
  } finally {
    ignoresLoading.value = false
  }
}

async function openIgnoreDrawer() {
  ignoresOpen.value = true
  await loadIgnores()
}

async function ignoreFiles(files: CoverageFile[], reason?: string) {
  if (!files.length || ignoring.value || !selectedRootId.value) return
  const target = coverage.value?.targetLanguage || targetLanguage.value
  ignoring.value = true
  let ignored = 0
  let failed = 0
  let failureMessage = ''
  try {
    for (const batch of chunkCoverageIgnoreFiles(files)) {
      try {
        const result = await $fetch<{ count?: number }>('/api/library/coverage/ignores', {
          method: 'POST',
          body: {
            rootId: selectedRootId.value,
            targetLanguage: target,
            ...(reason ? { reason } : {}),
            files: batch.map(file => ({ path: file.path }))
          }
        })
        ignored += Number(result?.count ?? batch.length)
      } catch (e: any) {
        failed += batch.length
        failureMessage = e?.data?.message || e?.message || failureMessage
      }
    }
    if (ignored > 0) {
      toast.add({
        title: failed > 0 ? '已忽略部分文件' : '已忽略文件',
        description: `已忽略 ${ignored} 个缺失文件${failed > 0 ? `，${failed} 个提交失败` : ''}`,
        color: failed > 0 ? 'warning' : 'success'
      })
      clearSelection()
      await loadCoverage()
      if (ignoresOpen.value) await loadIgnores()
    }
    if (failed > 0) {
      toast.add({
        title: ignored > 0 ? '部分忽略失败' : '忽略失败',
        description: failureMessage || `有 ${failed} 个文件未能忽略，可重试`,
        color: 'error'
      })
    }
  } finally {
    ignoring.value = false
  }
}

function ignoreFile(file: CoverageFile) {
  void ignoreFiles([file])
}

function ignoreEpisodeMissing(file: CoverageFile) {
  const episodeKey = file.episodeKey
  if (!episodeKey) {
    ignoreFile(file)
    return
  }
  const targets = (coverage.value?.files || []).filter(item => (
    item.status === 'missing' && item.episodeKey === episodeKey
  ))
  const unique = new Map<string, CoverageFile>()
  for (const item of targets.length ? targets : [file]) unique.set(item.path, item)
  void ignoreFiles(Array.from(unique.values()))
}

async function ignoreSelectedMissing() {
  if (!selectedMissingFiles.value.length) return
  if (selectedMissingFiles.value.length > 50) {
    const proceed = await confirm({
      title: `忽略 ${selectedMissingFiles.value.length} 个缺失文件？`,
      description: '忽略只影响覆盖提示和自动补齐，不会删除文件，也不会阻止手动创建任务。',
      confirmLabel: '确认忽略',
      cancelLabel: '取消',
      color: 'warning'
    })
    if (!proceed) return
  }
  await ignoreFiles(selectedMissingFiles.value)
}

async function unignoreFile(file: CoverageFile) {
  await unignorePaths([file.path], coverage.value?.targetLanguage || targetLanguage.value, true)
}

async function unignoreItem(item: CoverageIgnoreItem) {
  await unignorePaths([item.path], item.targetLanguage)
}

async function unignorePaths(paths: string[], language: string, includeWildcard = false) {
  if (!paths.length || unignoring.value || !selectedRootId.value) return
  unignoring.value = true
  const languages = includeWildcard && language !== '*'
    ? Array.from(new Set([language, '*']))
    : [language || '*']
  let removed = 0
  try {
    for (const target of languages) {
      const result = await $fetch<{ removed?: number }>('/api/library/coverage/ignores/unignore', {
        method: 'POST',
        body: {
          rootId: selectedRootId.value,
          targetLanguage: target,
          paths
        }
      })
      removed += Number(result?.removed || 0)
    }
    toast.add({ title: '已取消忽略', description: `已恢复 ${removed || paths.length} 个文件的覆盖检查`, color: 'success' })
    await loadCoverage()
    if (ignoresOpen.value) await loadIgnores()
  } catch (e: any) {
    toast.add({ title: '取消忽略失败', description: e?.data?.message || e?.message || '无法取消忽略', color: 'error' })
  } finally {
    unignoring.value = false
  }
}

async function unignoreAll() {
  if (!selectedRootId.value || unignoring.value) return
  const proceed = await confirm({
    title: '清空全部忽略记录？',
    description: '会恢复当前媒体库所有语言的覆盖缺失提示和自动补齐候选。',
    confirmLabel: '清空',
    cancelLabel: '取消',
    color: 'warning'
  })
  if (!proceed) return
  unignoring.value = true
  try {
    const result = await $fetch<{ removed?: number }>('/api/library/coverage/ignores/unignore', {
      method: 'POST',
      body: { rootId: selectedRootId.value, all: true }
    })
    toast.add({ title: '已清空忽略记录', description: `已恢复 ${result?.removed ?? 0} 个文件`, color: 'success' })
    await loadCoverage()
    await loadIgnores()
  } catch (e: any) {
    toast.add({ title: '清空忽略失败', description: e?.data?.message || e?.message || '无法清空忽略记录', color: 'error' })
  } finally {
    unignoring.value = false
  }
}

async function loadCoverage() {
  if (!selectedRootId.value) return
  const serial = ++requestSerial
  if (scanning.value) scanning.value = false
  loading.value = true
  error.value = ''
  try {
    const query: Record<string, string> = {
      rootId: selectedRootId.value,
      targetLanguage: targetLanguage.value,
      includeEmbedded: includeEmbedded.value ? '1' : '0'
    }
    const result = await $fetch<CoverageResponse>('/api/library/coverage', { query })
    if (serial !== requestSerial) return
    coverage.value = result
    page.value = 1
    pruneSelection()
    resetGroupExpansion()
  } catch (e: any) {
    if (serial !== requestSerial) return
    error.value = e?.data?.message || e?.message || '无法加载覆盖情况'
    toast.add({ title: '加载失败', description: error.value, color: 'error' })
  } finally {
    if (serial === requestSerial) loading.value = false
  }
}

async function scanCoverage() {
  if (!selectedRootId.value || scanning.value) return
  const serial = ++requestSerial
  if (loading.value) loading.value = false
  scanning.value = true
  error.value = ''
  try {
    const result = await $fetch<CoverageResponse>('/api/library/coverage/scan', {
      method: 'POST',
      body: {
        rootId: selectedRootId.value,
        targetLanguage: targetLanguage.value,
        includeEmbedded: includeEmbedded.value
      }
    })
    if (serial !== requestSerial) return
    coverage.value = result
    page.value = 1
    pruneSelection()
    resetGroupExpansion()
    const count = Number(result.scanned ?? result.summary?.total ?? result.files?.length ?? 0)
    toast.add({ title: '扫描完成', description: `共 ${count} 个文件`, color: 'success' })
  } catch (e: any) {
    if (serial !== requestSerial) return
    error.value = e?.data?.message || e?.message || '扫描覆盖失败'
    toast.add({ title: '扫描失败', description: error.value, color: 'error' })
  } finally {
    if (serial === requestSerial) scanning.value = false
  }
}

function translateSelectedMissing() {
  if (!selectedProcessableFiles.value.length || submitting.value) return
  translateDialogOpen.value = true
}

async function submitTranslateSelection(payload: CoverageTranslatePayload) {
  if (!payload.files.length || submitting.value) return
  if (payload.files.length > 50) {
    const proceed = await confirm({
      title: `创建 ${payload.files.length} 个翻译任务？`,
      description: '任务会按当前并发设置逐步处理，低功耗 NAS 建议先确认任务数和磁盘空间。',
      confirmLabel: '继续创建',
      cancelLabel: '再检查一下',
      color: 'warning'
    })
    if (!proceed) return
  }

  submitting.value = true
  try {
    const defaults = payload.defaults
    const result = await $fetch<{ taskIds?: string[], taskId?: string }>('/api/task', {
      method: 'POST',
      body: {
        files: payload.files,
        trackPolicy: defaults.trackPolicy,
        model: defaults.model,
        targetLanguage: defaults.targetLanguage,
        outputMode: defaults.outputMode,
        subtitleFormat: defaults.subtitleFormat,
        bilingualLayout: defaults.bilingualLayout,
        stylePreset: defaults.stylePreset,
        subtitleStyle: defaults.subtitleStyle
      }
    })
    const taskCount = Array.isArray(result?.taskIds) && result.taskIds.length
      ? result.taskIds.length
      : (result?.taskId ? 1 : payload.files.length)
    toast.add({ title: '已创建翻译任务', description: `已为 ${taskCount} 个文件创建任务`, color: 'success' })
    translateDialogOpen.value = false
    clearSelection()
    await loadCoverage()
  } catch (e: any) {
    toast.add({ title: '创建任务失败', description: e?.data?.message || e?.message || '无法创建翻译任务', color: 'error' })
  } finally {
    submitting.value = false
  }
}
</script>
