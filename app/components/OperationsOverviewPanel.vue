<template>
  <div class="fixed right-0 top-1/2 z-40 hidden -translate-y-1/2 lg:block">
    <button
      type="button"
      class="group relative flex w-12 flex-col items-center gap-1.5 rounded-l-2xl border border-r-0 border-gray-200/80 bg-white/95 py-2.5 shadow-lg backdrop-blur transition-all hover:-translate-x-1 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-gray-800 dark:bg-gray-950/95"
      :aria-expanded="drawerOpen"
      aria-haspopup="dialog"
      aria-label="打开运行与诊断"
      @click="openDrawer"
    >
      <span class="pointer-events-none absolute right-full top-1/2 mr-3 w-56 -translate-y-1/2 rounded-lg border border-gray-200/80 bg-white/95 px-2.5 py-2 text-xs text-gray-600 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 dark:border-gray-800 dark:bg-gray-900/95 dark:text-gray-300">
        <span class="block font-semibold text-gray-800 dark:text-gray-100">运行与诊断</span>
        <span class="mt-0.5 block">{{ overviewSummaryText || '运行、覆盖、费用与诊断' }}</span>
      </span>
      <span class="relative flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">
        <UIcon name="i-lucide-chart-no-axes-combined" class="h-4 w-4" />
        <span v-if="issueCount" class="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--app-danger-soft)] px-1 text-[10px] font-semibold text-[var(--ui-error)]">{{ issueCount }}</span>
      </span>
      <span class="text-[10px] font-semibold text-gray-600 dark:text-gray-300">诊断</span>
      <UIcon name="i-lucide-chevron-left" class="h-3 w-3 text-gray-400 dark:text-gray-500" />
    </button>
  </div>

  <USlideover
    v-model:open="drawerOpen"
    title="运行与诊断"
    :ui="{ content: 'w-full sm:max-w-3xl' }"
  >
    <template #body>
      <div class="space-y-3 p-4">
      <div v-if="pending" class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
        <UIcon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" /> 加载运行与诊断数据中...
      </div>
      <div v-else-if="error" class="space-y-2 rounded-xl border border-error-200/70 bg-error-50/80 p-3 text-xs text-error-700 dark:border-error-900/40 dark:bg-error-950/20 dark:text-error-300">
        <p>运行与诊断加载失败：{{ error.message || error }}</p>
        <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="pending" @click="refreshOverview" />
      </div>
      <template v-else-if="data">
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex flex-wrap gap-1" role="group" aria-label="运行与诊断视图">
            <UButton
              label="运行状态"
              size="xs"
              :color="activeTab === 'runtime' ? 'primary' : 'neutral'"
              variant="soft"
              :aria-pressed="activeTab === 'runtime'"
              @click="activeTab = 'runtime'"
            />
            <UButton
              label="诊断风险"
              size="xs"
              :color="activeTab === 'diagnostics' ? 'primary' : 'neutral'"
              variant="soft"
              :aria-pressed="activeTab === 'diagnostics'"
              @click="activeTab = 'diagnostics'"
            />
          </div>
          <UButton label="刷新" icon="i-lucide-refresh-cw" size="xs" color="neutral" variant="ghost" class="ml-auto" :loading="pending" @click="refreshOverview" />
        </div>

        <div v-show="activeTab === 'runtime'" class="mt-3 space-y-3">
          <div class="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <div v-for="card in runtimeKpis" :key="card.label" class="app-stat">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="stat-label">{{ card.label }}</p>
                  <p class="stat-value mt-1 text-gray-800 dark:text-gray-200">{{ card.value }}</p>
                </div>
                <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-50 dark:bg-gray-900/40" :class="card.iconClass">
                  <UIcon :name="card.icon" class="h-3.5 w-3.5" />
                </span>
              </div>
              <p v-if="card.hint" class="app-meta mt-1.5">{{ card.hint }}</p>
            </div>
          </div>

          <div class="grid gap-3 xl:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.55fr)]">
            <div class="app-card-muted p-3 sm:p-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="text-sm font-semibold text-gray-900 dark:text-gray-100">最近 7 天任务</p>
                <div class="flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
                  <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-primary-400/70" />创建</span>
                  <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-success-500" />完成</span>
                  <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-error-400" />失败</span>
                </div>
              </div>
              <div v-if="hasActivity" class="mt-4 flex h-32 items-end gap-2">
                <div v-for="item in data.runtime.activity" :key="item.date" class="group flex min-w-0 flex-1 flex-col items-center gap-1">
                  <div class="flex h-full w-full items-end justify-center gap-0.5">
                    <div class="w-1/3 rounded-t bg-primary-400/60 transition-all duration-500 group-hover:bg-primary-300/70" :style="{ height: barHeight(item.created) }" :title="`${item.date} 创建 ${item.created}`" />
                    <div class="w-1/3 rounded-t bg-success-500/85 transition-all duration-500 group-hover:bg-success-400" :style="{ height: barHeight(item.done) }" :title="`${item.date} 完成 ${item.done}`" />
                    <div class="w-1/3 rounded-t bg-error-400/80 transition-all duration-500 group-hover:bg-error-300" :style="{ height: barHeight(item.failed) }" :title="`${item.date} 失败 ${item.failed}`" />
                  </div>
                  <span class="text-xs text-gray-500 dark:text-gray-400">{{ item.label }}</span>
                </div>
              </div>
              <div v-else class="mt-4 flex h-32 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-gray-200 text-gray-500 dark:border-gray-800 dark:text-gray-400">
                <UIcon name="i-lucide-chart-no-axes-column" class="h-5 w-5" />
                <p class="app-meta">最近 7 天暂无任务活动</p>
              </div>
            </div>

            <div class="app-card-muted p-3 sm:p-4">
              <div class="flex items-center justify-between gap-2">
                <p class="text-sm font-semibold text-gray-900 dark:text-gray-100">字幕覆盖</p>
                <UButton label="查看" size="xs" color="neutral" variant="ghost" to="/coverage" />
              </div>
              <div class="mt-4 space-y-3">
                <div class="flex items-end justify-between gap-3">
                  <div>
                    <p class="app-meta">覆盖率</p>
                    <p class="text-2xl font-semibold tabular-nums text-gray-900 dark:text-gray-200">{{ coverageRate }}%</p>
                  </div>
                  <span class="app-pill app-pill-neutral">{{ data.runtime.coverage.done }} / {{ data.runtime.coverage.total }}</span>
                </div>
                <div class="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                  <div class="h-full rounded-full bg-success-500 transition-all duration-500" :style="{ width: `${coverageRate}%` }" />
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <span v-for="item in coverageLegend" :key="item.key" class="app-pill" :class="item.pillClass">{{ item.label }} {{ item.value }}</span>
                  <span v-if="!coverageLegend.length" class="app-caption">暂无覆盖数据</span>
                </div>
              </div>
              <p v-if="!data.runtime.coverage.available" class="app-meta mt-3">还没有覆盖索引，打开覆盖检查后会生成。</p>
            </div>
          </div>

          <div class="grid gap-3 md:grid-cols-3">
            <div class="app-stat p-3 sm:p-4">
              <p class="stat-label">队列预计</p>
              <p class="mt-1 text-2xl font-semibold tabular-nums text-gray-900 dark:text-gray-200">{{ formatEta(data.runtime.queue.etaSeconds) }}</p>
              <p class="app-meta mt-1">并发 {{ data.runtime.queue.concurrency }} · 平均 {{ formatDuration(data.runtime.queue.avgDurationMs) }}</p>
              <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                <div class="h-full rounded-full bg-info-500 transition-all duration-500" :style="{ width: `${Math.min(100, data.runtime.queue.running / Math.max(1, data.runtime.queue.concurrency) * 100)}%` }" />
              </div>
            </div>

            <div class="app-stat p-3 sm:p-4">
              <div class="flex items-center justify-between gap-2">
                <p class="stat-label">本月预算</p>
                <span class="app-meta">{{ data.runtime.cost.month }}</span>
              </div>
              <p class="mt-1 text-2xl font-semibold tabular-nums text-gray-900 dark:text-gray-200">${{ data.runtime.cost.spentUsd.toFixed(4) }}</p>
              <p class="app-meta mt-1">
                {{ data.runtime.cost.budgetEnabled ? `上限 $${data.runtime.cost.budgetUsd.toFixed(2)} · 剩余 $${data.runtime.cost.remainingUsd.toFixed(2)}` : '未启用预算上限' }}
              </p>
              <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                <div class="h-full rounded-full transition-all duration-500" :class="budgetPercent >= 90 ? 'bg-error-500' : budgetPercent >= 70 ? 'bg-warning-500' : 'bg-success-500'" :style="{ width: `${budgetPercent}%` }" />
              </div>
            </div>

            <div class="app-stat p-3 sm:p-4">
              <div class="flex items-center justify-between gap-2">
                <p class="stat-label">翻译记忆</p>
                <UIcon name="i-lucide-brain-circuit" class="h-4 w-4 text-primary-600 dark:text-primary-400" />
              </div>
              <p class="mt-1 text-2xl font-semibold tabular-nums text-gray-900 dark:text-gray-200">{{ data.runtime.memory.total.toLocaleString() }}</p>
              <p class="app-meta mt-1">命中后直接复用</p>
              <div class="mt-3 flex flex-wrap gap-1.5">
                <span v-for="item in data.runtime.memory.byLanguage.slice(0, 4)" :key="item.targetLanguage" class="app-pill app-pill-neutral">
                  {{ item.targetLanguage }} {{ item.entries }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div v-show="activeTab === 'diagnostics'" class="mt-3 space-y-3">
          <div class="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
            <div v-for="stat in diagnosticStats" :key="stat.label" class="app-stat px-3 py-2">
              <p class="stat-label">{{ stat.label }}</p>
              <p class="mt-0.5 text-lg font-semibold tabular-nums" :class="stat.className">{{ stat.value }}</p>
            </div>
          </div>

          <div class="grid gap-3 xl:grid-cols-3">
            <div class="app-stat space-y-2 p-3">
              <p class="app-section-title">高风险标签</p>
              <div class="flex flex-wrap gap-2">
                <span v-for="risk in data.diagnostics.riskTags.slice(0, 8)" :key="risk.tag" class="app-pill app-pill-primary">{{ riskTagLabel(risk.tag) }} × {{ risk.count }}</span>
                <span v-if="!data.diagnostics.riskTags.length" class="app-caption">暂无</span>
              </div>
            </div>
            <div class="app-stat space-y-2 p-3">
              <p class="app-section-title">响应异常</p>
              <div class="flex flex-wrap gap-2">
                <span v-for="issue in data.diagnostics.responseIssues.slice(0, 8)" :key="issue.issue" class="app-pill app-pill-warning">{{ issueLabel(issue.issue) }} × {{ issue.count }}</span>
                <span v-if="!data.diagnostics.responseIssues.length" class="app-caption">暂无</span>
              </div>
            </div>
            <div class="app-stat space-y-2 p-3">
              <p class="app-section-title">核对原因</p>
              <div class="flex flex-wrap gap-2">
                <span v-for="reason in data.diagnostics.reviewReasons.slice(0, 8)" :key="reason.reason" class="app-pill app-pill-error">{{ reviewReasonLabel(reason.reason) }} × {{ reason.count }}</span>
                <span v-if="!data.diagnostics.reviewReasons.length" class="app-caption">暂无</span>
              </div>
            </div>
          </div>
        </div>
      </template>
      </div>
    </template>
  </USlideover>
</template>

<script setup lang="ts">
import { reviewReasonLabel } from '~~/shared/reviewLabels'
import type { OperationsOverview } from '~~/types'

const activeTab = ref<'runtime' | 'diagnostics'>('runtime')
const drawerOpen = ref(false)
const { data, pending, error, execute } = useLazyFetch<OperationsOverview>('/api/operations/overview', {
  server: false,
  immediate: false
})
const issueCount = computed(() => {
  const summary = data.value?.diagnostics.summary
  return summary ? Number(summary.errorTasks || 0) + Number(summary.cancelledTasks || 0) : 0
})

function openDrawer() {
  drawerOpen.value = true
  if (!data.value && !pending.value) void execute()
}

const riskTagLabels: Record<string, string> = {
  non_dialogue: '非对白内容',
  lyrics: '歌词/吟唱',
  formatting_tokens: '格式标记密集',
  repeated_short_lines: '短句重复较多',
  punctuation_heavy: '符号密集',
  speaker_labels: '说话人标签',
  mixed_language: '多语言混杂',
  long_lines: '长句较多'
}
const issueLabels: Record<string, string> = {
  empty: '空响应',
  refusal: '疑似拒答',
  filtered: '已被过滤',
  structured: '结构化输出',
  plain: '文本输出(正常)'
}
const riskTagLabel = (tag: string) => riskTagLabels[tag] || tag
const issueLabel = (issue: string) => issueLabels[issue] || issue

function refreshOverview() {
  if (!pending.value) void execute()
}

const runtimeKpis = computed(() => {
  const runtime = data.value?.runtime
  return [
    { label: '运行中', value: runtime?.tasks.active || 0, icon: 'i-lucide-activity', iconClass: 'text-info-600 dark:text-info-400', hint: `排队 ${runtime?.tasks.queued || 0} 个任务` },
    { label: '待核对', value: runtime?.tasks.review || 0, icon: 'i-lucide-list-checks', iconClass: 'text-warning-600 dark:text-warning-400' },
    { label: '字幕缺失', value: runtime?.coverage.missing || 0, icon: 'i-lucide-circle-dashed', iconClass: 'text-warning-700 dark:text-warning-300' },
    { label: '失败任务', value: runtime?.tasks.failed || 0, icon: 'i-lucide-circle-alert', iconClass: 'text-error-600 dark:text-error-400' }
  ]
})

const diagnosticStats = computed(() => {
  const diagnostics = data.value?.diagnostics
  if (!diagnostics) return []
  return [
    { label: '完成', value: diagnostics.summary.doneTasks, className: 'text-success-600 dark:text-success-400' },
    { label: '待核对', value: diagnostics.summary.reviewTasks, className: 'text-warning-600 dark:text-warning-400' },
    { label: '失败', value: diagnostics.summary.errorTasks, className: 'text-error-600 dark:text-error-400' },
    { label: '取消', value: diagnostics.summary.cancelledTasks, className: 'text-gray-600 dark:text-gray-400' },
    { label: '缺条', value: diagnostics.translation.missingIdChunks, className: 'text-gray-800 dark:text-gray-200' },
    { label: '重试', value: diagnostics.translation.retriedChunks, className: 'text-gray-800 dark:text-gray-200' },
    { label: '补译', value: diagnostics.translation.singleRetriedChunks, className: 'text-gray-800 dark:text-gray-200' },
    { label: '回退', value: diagnostics.translation.fallbackChunks, className: 'text-gray-800 dark:text-gray-200' }
  ]
})

const overviewSummaryText = computed(() => {
  const value = data.value
  if (!value) return ''
  const abnormalResponses = value.diagnostics.responseIssues
    .filter(item => ['empty', 'refusal', 'filtered'].includes(item.issue))
    .reduce((sum, item) => sum + Number(item.count || 0), 0)
  return [
    `运行中 ${value.runtime.tasks.active}`,
    `待核对 ${value.runtime.tasks.review}`,
    `缺失字幕 ${value.runtime.coverage.missing}`,
    `异常响应 ${abnormalResponses} 次`,
    `本月 $${value.runtime.cost.spentUsd.toFixed(2)}`
  ].join(' · ')
})

const hasActivity = computed(() => (data.value?.runtime.activity || []).some(item => item.created + item.done + item.failed > 0))
const maxActivity = computed(() => Math.max(1, ...(data.value?.runtime.activity || []).map(item => Math.max(item.created, item.done, item.failed))))
function barHeight(value: number) {
  if (!value) return '0%'
  return `${Math.max(4, (value / maxActivity.value) * 100)}%`
}

const coverageLegend = computed(() => {
  const coverage = data.value?.runtime.coverage
  if (!coverage) return []
  return [
    { key: 'done', label: '已完成', value: coverage.done, pillClass: 'app-pill-success' },
    { key: 'missing', label: '缺失', value: coverage.missing, pillClass: 'app-pill-missing' },
    { key: 'review', label: '待核对', value: coverage.review, pillClass: 'app-pill-warning' },
    { key: 'processing', label: '处理中', value: coverage.processing, pillClass: 'app-pill-info' },
    { key: 'failed', label: '失败', value: coverage.failed, pillClass: 'app-pill-error' }
  ].filter(item => item.value > 0)
})
const coverageRate = computed(() => {
  const coverage = data.value?.runtime.coverage
  if (!coverage?.total) return 0
  return Math.round((coverage.done / coverage.total) * 100)
})
const budgetPercent = computed(() => {
  const cost = data.value?.runtime.cost
  if (!cost?.budgetEnabled || !cost.budgetUsd) return 0
  return Math.min(100, Math.round((cost.spentUsd / cost.budgetUsd) * 100))
})

function formatDuration(ms: number) {
  if (!ms) return '尚无数据'
  const minutes = Math.round(ms / 60000)
  if (minutes < 1) return '<1 分钟'
  if (minutes < 60) return `${minutes} 分钟`
  return `${(minutes / 60).toFixed(1)} 小时`
}
function formatEta(seconds: number) {
  if (!seconds) return '暂无估算'
  if (seconds < 60) return `${seconds} 秒`
  if (seconds < 3600) return `${Math.round(seconds / 60)} 分钟`
  return `${(seconds / 3600).toFixed(1)} 小时`
}
</script>
