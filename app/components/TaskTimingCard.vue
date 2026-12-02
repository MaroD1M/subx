<template>
  <div class="app-card-muted grid grid-cols-2 gap-x-4 gap-y-3 px-3 py-3 sm:grid-cols-3 sm:px-4 xl:grid-cols-6">
    <div class="min-w-0">
      <p class="app-meta font-medium">{{ timingStartLabel }}</p>
      <p class="mt-1 truncate text-sm font-semibold text-gray-800 dark:text-gray-100" :title="timingStartText">{{ timingStartText }}</p>
    </div>
    <div v-if="!isTerminalTask" class="min-w-0">
      <p class="app-meta font-medium">{{ timingElapsedLabel }}</p>
      <p class="mt-1 text-sm font-semibold" :class="isPausedTask || isPausePending ? 'text-warning-700 dark:text-warning-300' : isWaitingTask ? 'text-info-700 dark:text-info-300' : 'text-gray-800 dark:text-gray-100'">{{ timingElapsedText }}</p>
    </div>
    <div v-if="showStageTiming" class="min-w-0">
      <p class="app-meta font-medium">{{ stageTimingLabel }}</p>
      <p class="mt-1 text-sm font-semibold text-gray-800 dark:text-gray-100">{{ stageElapsedText }}</p>
    </div>
    <div v-if="isExecutingTask" class="min-w-0">
      <p class="app-meta font-medium">当前阶段预计</p>
      <p class="mt-1 text-sm font-semibold text-gray-800 dark:text-gray-100">{{ timingStageEtaText }}</p>
    </div>
    <div v-if="!isTerminalTask" class="min-w-0">
      <p class="app-meta font-medium">预计剩余</p>
      <p class="mt-1 text-sm font-semibold" :class="isPausedTask || isPausePending ? 'text-warning-700 dark:text-warning-300' : isWaitingTask ? 'text-info-700 dark:text-info-300' : 'text-gray-800 dark:text-gray-100'">{{ timingEtaText }}</p>
    </div>
    <div v-if="timingEtaClock && !isTerminalTask" class="min-w-0">
      <p class="app-meta font-medium">预计完成</p>
      <p class="mt-1 text-sm font-semibold text-gray-800 dark:text-gray-100">{{ timingEtaClock }}</p>
    </div>
    <div v-if="isTerminalTask && timingFinishedText" class="min-w-0">
      <p class="app-meta font-medium">完成时间</p>
      <p class="mt-1 truncate text-sm font-semibold text-gray-800 dark:text-gray-100" :title="timingFinishedText">{{ timingFinishedText }}</p>
    </div>
    <div v-if="isTerminalTask && totalElapsedText" class="min-w-0">
      <p class="app-meta font-medium">总耗时</p>
      <p class="mt-1 text-sm font-semibold text-gray-800 dark:text-gray-100">{{ totalElapsedText }}</p>
    </div>
    <div v-if="isTerminalTask && effectiveElapsedText" class="min-w-0">
      <p class="app-meta font-medium">有效执行</p>
      <p class="mt-1 text-sm font-semibold text-gray-800 dark:text-gray-100">{{ effectiveElapsedText }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { formatDateTime } from '~~/shared/time'
import {
  computeActiveElapsedMs,
  computeStageElapsedMs,
  computeTaskEtaMs,
  computeTotalElapsedMs,
  computeWaitElapsedMs,
  formatDuration,
  smoothEtaMs,
  type TaskProgressSample
} from '~~/shared/taskTiming'

const ACTIVE_STATUSES = new Set(['probing', 'extracting', 'extracting_audio', 'transcribing', 'ocr', 'parsing', 'translating', 'exporting'])

const props = defineProps<{
  task: Record<string, any>
  timeZone: string
}>()

const nowTick = ref(Date.now())
const progressSamples = ref<TaskProgressSample[]>([])
const smoothedOverallEta = ref<number | null>(null)
let timer: ReturnType<typeof setInterval> | null = null

const step = computed(() => String(props.task.step || ''))
const isQueuedTask = computed(() => step.value === 'queued')
const isRetryingTask = computed(() => step.value === 'retrying')
const isWaitingTask = computed(() => isQueuedTask.value || isRetryingTask.value)
const isExecutingTask = computed(() => ACTIVE_STATUSES.has(step.value))
const isPausedTask = computed(() => step.value === 'paused')
const isPausePending = computed(() => Boolean(props.task.pauseRequested) && !isPausedTask.value)
const isTerminalTask = computed(() => ['done', 'error', 'cancelled', 'review'].includes(step.value))
const hasPausedHistory = computed(() => Number(props.task.pausedTotalMs || 0) > 0)
const sourceType = computed(() => {
  const explicit = String(props.task.sourceType || '')
  if (explicit) return explicit
  if (step.value === 'ocr') return 'ocr'
  if (['transcribing', 'extracting_audio'].includes(step.value)) return 'asr'
  return ''
})
const isRecognitionStage = computed(() => (
  ['asr', 'ocr'].includes(sourceType.value)
  && ['probing', 'extracting', 'extracting_audio', 'transcribing', 'ocr', 'paused'].includes(step.value)
))
const timingInput = computed(() => ({
  status: String(props.task.step || ''),
  progress: Number(props.task.progress || 0),
  stepProgress: Number(props.task.stepProgress || 0),
  completedChunks: Number(props.task.completedChunks || 0),
  totalChunks: Number(props.task.totalChunks || 0),
  createdAt: props.task.createdAt,
  updatedAt: props.task.updatedAt,
  startedAt: props.task.startedAt,
  stepStartedAt: props.task.stepStartedAt,
  finishedAt: props.task.finishedAt,
  pausedAt: props.task.pausedAt,
  pausedTotalMs: Number(props.task.pausedTotalMs || 0),
  queuedAt: props.task.queuedAt,
  waitTotalMs: Number(props.task.waitTotalMs || 0),
  activeTotalMs: props.task.activeTotalMs == null ? undefined : Number(props.task.activeTotalMs),
  retryWaitTotalMs: Number(props.task.retryWaitTotalMs || 0),
  attemptStartedAt: props.task.attemptStartedAt
}))
const activeElapsedMs = computed(() => computeActiveElapsedMs(timingInput.value, nowTick.value))
const waitElapsedMs = computed(() => computeWaitElapsedMs(timingInput.value, nowTick.value))
const totalElapsedMs = computed(() => computeTotalElapsedMs(timingInput.value, nowTick.value))
const stageElapsedMs = computed(() => computeStageElapsedMs(timingInput.value, nowTick.value))
const rawEta = computed(() => computeTaskEtaMs(timingInput.value, progressSamples.value, nowTick.value))
const overallEtaMs = computed(() => smoothedOverallEta.value ?? rawEta.value.overallMs)
const stageEtaMs = computed(() => rawEta.value.stageMs)

watch(() => rawEta.value.overallMs, (next) => {
  smoothedOverallEta.value = next == null ? null : smoothEtaMs(smoothedOverallEta.value, next)
})

const timingStartLabel = computed(() => props.task.startedAt ? '开始处理' : '创建时间')
const timingStartText = computed(() => formatDateTime(props.task.startedAt || props.task.createdAt, props.timeZone))
const timingElapsedLabel = computed(() => isWaitingTask.value && !props.task.startedAt ? '已等待' : isPausedTask.value ? '已进行（暂停中）' : '已进行')
const timingElapsedText = computed(() => formatDuration(isWaitingTask.value && !props.task.startedAt ? waitElapsedMs.value : activeElapsedMs.value))
const stageElapsedText = computed(() => formatDuration(stageElapsedMs.value))
const stageTimingLabel = computed(() => hasPausedHistory.value ? '当前阶段（本次恢复后）' : '当前阶段')
const showStageTiming = computed(() => isExecutingTask.value && Boolean(props.task.stepStartedAt))
const timingEtaText = computed(() => {
  if (isWaitingTask.value) return isRetryingTask.value ? '等待重试' : '等待开始'
  if (isPausedTask.value || isPausePending.value) return '已暂停'
  if (isTerminalTask.value) return '—'
  if (isRecognitionStage.value) return '翻译阶段开始后估算'
  const eta = overallEtaMs.value
  return eta == null ? '估算中' : `约 ${formatDuration(eta)}`
})
const timingStageEtaText = computed(() => {
  if (isWaitingTask.value) return isRetryingTask.value ? '等待重试' : '等待开始'
  if (isPausedTask.value || isPausePending.value) return '已暂停'
  if (isTerminalTask.value) return '—'
  if (hasPausedHistory.value) return '—'
  return stageEtaMs.value == null ? '估算中' : `约 ${formatDuration(stageEtaMs.value)}`
})
const timingEtaClock = computed(() => {
  if (!isExecutingTask.value || isPausePending.value || isRecognitionStage.value) return ''
  const eta = overallEtaMs.value
  if (eta == null) return ''
  return formatDateTime(new Date(nowTick.value + eta), props.timeZone)
})
const timingFinishedText = computed(() => props.task.finishedAt ? formatDateTime(props.task.finishedAt, props.timeZone) : '')
const totalElapsedText = computed(() => props.task.finishedAt ? formatDuration(totalElapsedMs.value) : '')
const effectiveElapsedText = computed(() => isTerminalTask.value ? formatDuration(activeElapsedMs.value) : '')

function recordProgressSample() {
  const progress = Number(props.task.progress || 0)
  if (!props.task.createdAt || progress <= 0 || isPausedTask.value || isTerminalTask.value) return
  const last = progressSamples.value[progressSamples.value.length - 1]
  const now = Date.now()
  if (!last || last.progress !== progress) {
    progressSamples.value.push({ at: now, progress })
  }
  const cutoff = now - 120_000
  progressSamples.value = progressSamples.value.filter(sample => sample.at >= cutoff)
}

watch(() => props.task.step, () => {
  progressSamples.value = []
  smoothedOverallEta.value = null
})
watch(() => [props.task.step, props.task.progress, props.task.stepProgress], recordProgressSample, { immediate: true })

function stopTimer() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

function startTimer() {
  if (timer || isTerminalTask.value) return
  timer = setInterval(() => { nowTick.value = Date.now() }, 1000)
}

watch(isTerminalTask, (terminal) => {
  if (terminal) stopTimer()
  else startTimer()
})

onMounted(() => {
  startTimer()
})

onUnmounted(() => {
  stopTimer()
})
</script>
