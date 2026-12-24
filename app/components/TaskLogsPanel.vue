<template>
  <div class="app-card overflow-hidden">
    <div class="flex flex-col gap-2 border-b border-gray-100 px-3 py-3 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between sm:px-4">
      <div class="min-w-0 space-y-1">
        <div class="flex items-center gap-2 text-gray-800 dark:text-gray-100" title="仅记录任务处理过程，不包含页面实时连接状态">
          <UIcon name="i-lucide-logs" class="h-4 w-4 text-primary-700 dark:text-primary-400" />
          <span class="text-sm font-semibold">任务执行日志</span>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UBadge color="neutral" variant="subtle">显示 {{ displayedLogs.length }} / {{ logs.length }} 条</UBadge>
        <UButton
          v-if="logs.length > compactLogLimit"
          :label="showAllLogs ? '收起次要日志' : '显示全部日志'"
          size="xs"
          color="neutral"
          variant="ghost"
          class="h-7 px-2"
          @click="showAllLogs = !showAllLogs"
        />
      </div>
    </div>

    <div ref="logContainer" class="custom-scrollbar h-56 divide-y divide-gray-100 overflow-y-auto dark:divide-gray-800" role="log" aria-label="任务执行日志">
      <div v-if="!displayedLogs.length && !currentText" class="p-3">
        <AppEmptyState icon="i-lucide-logs" title="暂无任务日志" description="任务开始执行后会在这里显示处理日志。" />
      </div>
      <div
        v-for="(log, i) in displayedLogs"
        :key="i"
        class="content-auto-node px-3 py-2.5 sm:px-4"
        :class="logRowClass(log)"
      >
        <div class="flex items-start gap-3">
          <div class="flex w-[68px] shrink-0 flex-row items-center gap-2 sm:w-[78px] sm:flex-col sm:items-start sm:gap-1">
            <ClientOnly><span class="text-[12px] leading-none tabular-nums text-gray-500 dark:text-gray-400">{{ log.timestamp }}</span></ClientOnly>
            <UBadge size="sm" variant="soft" :color="logBadgeColor(log)" class="shrink-0">{{ logCategoryLabel(log) }}</UBadge>
          </div>
          <p class="min-w-0 flex-1 break-words text-sm leading-6" :class="logMessageClass(log)">{{ log.message }}</p>
        </div>
      </div>

      <div v-if="currentText" class="bg-success-50/60 px-3 py-2.5 dark:bg-success-500/10 sm:px-4">
        <div class="flex items-start gap-3">
          <div class="flex w-[68px] shrink-0 flex-row items-center gap-2 sm:w-[78px] sm:flex-col sm:items-start sm:gap-1">
            <ClientOnly><span class="text-[12px] leading-none tabular-nums text-gray-500 dark:text-gray-400">{{ currentTextTimestamp || formatClock() }}</span></ClientOnly>
            <UBadge size="sm" variant="soft" color="success" class="shrink-0">实时进度</UBadge>
          </div>
          <p class="min-w-0 flex-1 break-words text-sm leading-6 text-success-700 dark:text-success-300">{{ currentText }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { formatClock as formatClockInZone } from '~~/shared/time'

type TaskLogEntry = { type: 'info' | 'error', message: string, timestamp: string, category?: 'system' | 'translation' | 'export' | 'error' | 'process' }

const props = defineProps<{
  logs: TaskLogEntry[]
  currentText?: string | null
  currentTextTimestamp?: string
}>()

const timeZone = useTimeZone()
const logContainer = ref<HTMLElement | null>(null)
const showAllLogs = ref(false)
const compactLogLimit = 12

function formatClock() {
  return formatClockInZone(new Date(), timeZone)
}

const displayedLogs = computed(() => {
  if (showAllLogs.value || props.logs.length <= compactLogLimit) return props.logs
  const importantIndices = new Set<number>()
  for (let i = 0; i < props.logs.length; i++) {
    const log = props.logs[i]!
    const category = resolveLogCategory(log)
    if (log.type === 'error' || category === 'system' || category === 'export') importantIndices.add(i)
  }
  const recentStart = Math.max(0, props.logs.length - 4)
  for (let i = recentStart; i < props.logs.length; i++) importantIndices.add(i)
  return props.logs.filter((_, index) => importantIndices.has(index))
})

watch(() => props.logs, () => {
  nextTick(() => {
    if (logContainer.value) logContainer.value.scrollTop = logContainer.value.scrollHeight
  })
}, { deep: true })

function resolveLogCategory(log: TaskLogEntry) {
  if (log.category) return log.category
  const text = log.message || ''
  if (log.type === 'error' || /\b(?:error|failed|failure)\b|失败|错误|中断|断开|异常|取消/i.test(text)) return 'error'
  if (/导出|保存|输出文件|write/i.test(text)) return 'export'
  if (/翻译|文本块|chunk|tokens|模型|术语表|风格/i.test(text)) return 'translation'
  if (/提取|解析|SRT|字幕|初始化|队列|状态变更|创建|加载/i.test(text)) return 'system'
  return 'process'
}

function logCategoryLabel(log: TaskLogEntry) {
  const labels = { system: '系统', translation: '翻译', export: '导出', error: '错误', process: '过程' }
  return labels[resolveLogCategory(log)] || '过程'
}

function logBadgeColor(log: TaskLogEntry) {
  switch (resolveLogCategory(log)) {
    case 'error': return 'error'
    case 'export': return 'success'
    case 'translation': return 'primary'
    case 'system': return 'warning'
    default: return 'neutral'
  }
}

function logRowClass(log: TaskLogEntry) {
  switch (resolveLogCategory(log)) {
    case 'error': return 'border-l-2 border-l-error-500 bg-error-50/40 dark:bg-error-500/5'
    case 'export': return 'border-l-2 border-l-success-500'
    case 'translation': return 'border-l-2 border-l-primary-400'
    case 'system': return 'border-l-2 border-l-warning-400'
    default: return 'border-l-2 border-l-transparent'
  }
}

function logMessageClass(log: TaskLogEntry) {
  switch (resolveLogCategory(log)) {
    case 'error': return 'text-error-700 dark:text-error-300'
    case 'system': return 'text-gray-800 dark:text-gray-100'
    default: return 'text-gray-700 dark:text-gray-300'
  }
}
</script>
