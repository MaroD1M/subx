<template>
  <div class="space-y-4">
    <TouchPageHeader
      eyebrow="任务详情"
      :title="pageTitle"
      :description="task?.filePath || taskId"
      back-to="/touch/history"
      back-label="返回历史"
    >
      <template #actions>
        <UButton
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="soft"
          size="md"
          class="h-11 w-11 justify-center"
          :loading="refreshing"
          aria-label="刷新任务"
          title="刷新"
          @click="refreshAll"
        />
      </template>
    </TouchPageHeader>

    <div v-if="loading && !task" class="touch-section space-y-3">
      <div class="skeleton h-6 w-1/2" />
      <div class="skeleton h-3 w-full" />
      <div class="skeleton h-24 w-full" />
    </div>

    <div v-else-if="error && !task" class="app-info-banner app-info-error flex-col items-stretch gap-3 p-4">
      <p class="break-all">{{ error }}</p>
      <UButton label="重试" icon="i-lucide-refresh-cw" size="md" color="error" variant="soft" class="self-start" @click="load()" />
    </div>

    <template v-else-if="task">
      <section class="touch-section space-y-3">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="app-stat-label">当前阶段</p>
            <h2 class="mt-1 flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-gray-100">
              <UIcon :name="stageIcon" class="h-5 w-5 shrink-0" :class="stageIconClass" />
              <span class="min-w-0 break-words">{{ stageTitle }}</span>
            </h2>
          </div>
          <span class="shrink-0 text-right">
            <span class="block text-[12px] font-medium text-gray-500 dark:text-gray-400">总进度</span>
            <span class="block text-3xl font-semibold tabular-nums text-gray-900 dark:text-gray-100">{{ progress }}%</span>
          </span>
        </div>
        <p v-if="task.stepMessage" class="app-caption break-words">{{ task.stepMessage }}</p>
        <UProgress
          :model-value="progress"
          size="xl"
          :color="progressColor"
          class="h-2.5 overflow-hidden rounded-full"
          aria-label="任务进度"
        />
        <TaskTimingCard :task="timingTask" :time-zone="timeZone" />
        <div v-if="task.error" class="app-info-banner app-info-error text-xs leading-5">
          <span class="break-all">{{ task.error }}</span>
        </div>
        <dl class="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-gray-50/80 p-3 text-xs dark:bg-gray-900/40">
          <div>
            <dt class="text-gray-500 dark:text-gray-400">模型</dt>
            <dd class="mt-0.5 break-all font-medium text-gray-800 dark:text-gray-200">{{ task.model || '默认模型' }}</dd>
          </div>
          <div>
            <dt class="text-gray-500 dark:text-gray-400">目标语言</dt>
            <dd class="mt-0.5 font-medium text-gray-800 dark:text-gray-200">{{ languageLabel(task.targetLanguage) }}</dd>
          </div>
          <div>
            <dt class="text-gray-500 dark:text-gray-400">输出</dt>
            <dd class="mt-0.5 break-words font-medium text-gray-800 dark:text-gray-200">{{ outputSummary }}</dd>
          </div>
          <div>
            <dt class="text-gray-500 dark:text-gray-400">字幕来源</dt>
            <dd class="mt-0.5 font-medium text-gray-800 dark:text-gray-200">{{ sourceTypeLabel }}</dd>
          </div>
          <div>
            <dt class="text-gray-500 dark:text-gray-400">创建时间</dt>
            <dd class="mt-0.5 font-medium text-gray-800 dark:text-gray-200">{{ formatDate(task.createdAt) }}</dd>
          </div>
          <div v-if="task.contentTitle" class="col-span-2">
            <dt class="text-gray-500 dark:text-gray-400">作品</dt>
            <dd class="mt-0.5 break-words font-medium text-gray-800 dark:text-gray-200">{{ task.contentTitle }}</dd>
          </div>
          <div v-if="['asr', 'ocr'].includes(String(task.sourceType || ''))">
            <dt class="text-gray-500 dark:text-gray-400">源语言</dt>
            <dd class="mt-0.5 font-medium text-gray-800 dark:text-gray-200">{{ languageLabel(task.sourceLanguage) }}</dd>
          </div>
          <div v-if="['asr', 'ocr'].includes(String(task.sourceType || ''))">
            <dt class="text-gray-500 dark:text-gray-400">ASR 置信度</dt>
            <dd class="mt-0.5 font-medium text-gray-800 dark:text-gray-200">{{ task.asrConfidence != null ? `${(Number(task.asrConfidence) * 100).toFixed(1)}%` : '—' }}</dd>
          </div>
        </dl>
        <div v-if="reviewDiagnosticsIssues.length" class="space-y-2 rounded-xl border border-[color:var(--border-subtle)] p-3">
          <p class="text-xs font-semibold text-gray-700 dark:text-gray-200">核对问题分布</p>
          <div class="flex flex-wrap gap-1.5">
            <span v-for="issue in reviewDiagnosticsIssues" :key="issue.reason" class="app-pill app-pill-warning">
              {{ reviewReasonLabel(issue.reason) }} · {{ issue.count }}
            </span>
          </div>
        </div>
      </section>

      <section v-if="canReview || canDownload" class="touch-section flex flex-wrap gap-2">
        <UButton
          v-if="canReview"
          label="进入字幕核对"
          icon="i-lucide-list-checks"
          size="md"
          color="primary"
          class="min-h-12 flex-1 justify-center"
          @click="openReview"
        />
        <UButton
          v-if="canDownload"
          label="下载字幕"
          icon="i-lucide-download"
          size="md"
          color="neutral"
          variant="soft"
          class="min-h-12 flex-1 justify-center"
          @click="downloadResult"
        />
      </section>

      <div v-if="!terminal" class="touch-action-bar">
        <div class="flex gap-2">
          <UButton
            v-if="canResume"
            label="继续任务"
            icon="i-lucide-play"
            size="md"
            color="primary"
            class="min-h-12 flex-1 justify-center"
            :loading="actionLoading === 'resume'"
            :disabled="Boolean(actionLoading)"
            @click="resumeTask"
          />
          <UButton
            v-else-if="pausePending"
            label="暂停中…"
            icon="i-lucide-loader-2"
            size="md"
            color="warning"
            variant="soft"
            class="min-h-12 flex-1 justify-center"
            disabled
          />
          <UButton
            v-else-if="canPauseTask"
            label="暂停任务"
            icon="i-lucide-pause"
            size="md"
            color="warning"
            variant="soft"
            class="min-h-12 flex-1 justify-center"
            :loading="actionLoading === 'pause'"
            :disabled="Boolean(actionLoading)"
            @click="pauseTask"
          />
          <UButton
            label="取消任务"
            icon="i-lucide-octagon-x"
            size="md"
            color="error"
            variant="soft"
            class="min-h-12 flex-1 justify-center"
            :loading="actionLoading === 'cancel'"
            :disabled="Boolean(actionLoading)"
            @click="cancelTask"
          />
        </div>
      </div>

      <section class="touch-section space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="app-section-title">执行日志</h2>
          <span class="app-caption">最近 {{ logs.length }} 条</span>
        </div>
        <div v-if="!logs.length" class="app-caption rounded-xl bg-gray-50 p-4 text-center dark:bg-gray-900/40">暂无任务日志</div>
        <div v-else class="custom-scrollbar max-h-[52vh] space-y-2 overflow-y-auto pr-1">
          <div v-for="(log, index) in logs" :key="index" class="rounded-xl border border-[color:var(--border-subtle)] bg-gray-50/70 p-3 dark:bg-gray-900/40">
            <p class="break-words text-xs leading-5" :class="log.level === 'error' ? 'text-[color:var(--ui-error)]' : 'text-gray-700 dark:text-gray-200'">{{ log.message }}</p>
            <p class="app-caption mt-1">{{ formatLogTime(log.createdAt) }}</p>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { LANGUAGE_OPTIONS } from '~~/shared/languages'
import { OUTPUT_MODE_LABELS, SOURCE_TYPE_LABELS_LONG, SUBTITLE_FORMAT_LABELS, taskLabel } from '~~/shared/taskLabels'
import { reviewReasonLabel } from '~~/shared/reviewLabels'
import { formatDateTime } from '~~/shared/time'
import TaskTimingCard from '../../../components/TaskTimingCard.vue'
import TouchPageHeader from '../../../components/touch/TouchPageHeader.vue'

useHead({ title: '任务详情 - SubX 触控端' })

const route = useRoute()
const taskId = String(route.params.id || '')
const toast = useToast()
const { confirm } = useConfirm()
const timeZone = useTimeZone()
const task = ref<any>(null)
const logs = ref<any[]>([])
const loading = ref(true)
const refreshing = ref(false)
const error = ref('')
const actionLoading = ref<'' | 'pause' | 'resume' | 'cancel'>('')
let pollTimer: ReturnType<typeof setInterval> | null = null

const STEP_LABELS: Record<string, string> = {
  queued: '排队等待',
  probing: '探测视频信息',
  extracting: '提取字幕',
  extracting_audio: '提取音频',
  transcribing: '语音识别中',
  ocr: '字幕 OCR 中',
  parsing: '解析字幕',
  translating: '翻译中',
  exporting: '导出字幕',
  done: '任务完成',
  review: '等待人工核对',
  paused: '任务已暂停',
  error: '任务失败',
  cancelled: '任务已取消',
  retrying: '自动重试中'
}

const step = computed(() => String(task.value?.step || task.value?.status || ''))
const timingTask = computed(() => ({ ...(task.value || {}), step: step.value }))
const sourceTypeLabel = computed(() => taskLabel(SOURCE_TYPE_LABELS_LONG, task.value?.sourceType || task.value?.source_type, '自动判断'))
const reviewDiagnosticsIssues = computed(() => Array.isArray(task.value?.reviewDiagnostics?.issues) ? task.value.reviewDiagnostics.issues : [])
const terminal = computed(() => ['done', 'error', 'cancelled', 'review'].includes(step.value))
const pausePending = computed(() => Boolean(task.value?.pauseRequested) && step.value !== 'paused')
const canResume = computed(() => step.value === 'paused' && !pausePending.value)
const canPauseTask = computed(() => !task.value?.pauseRequested
  && (task.value?.sourceType === 'asr' || ['extracting_audio', 'transcribing'].includes(step.value))
  && !['parsing', 'translating', 'exporting', 'review', 'done', 'error', 'cancelled', 'paused'].includes(step.value))
const progress = computed(() => Math.max(0, Math.min(100, Number(task.value?.progress || 0))))
const pageTitle = computed(() => task.value?.step === 'done' ? '任务完成' : STEP_LABELS[step.value] || '任务处理中')
const stageTitle = computed(() => STEP_LABELS[step.value] || '任务处理中')
const stageIcon = computed(() => {
  if (step.value === 'done') return 'i-lucide-circle-check-big'
  if (step.value === 'error' || step.value === 'cancelled') return 'i-lucide-circle-alert'
  if (step.value === 'paused') return 'i-lucide-pause'
  if (step.value === 'review') return 'i-lucide-list-checks'
  return 'i-lucide-loader-2'
})
const stageIconClass = computed(() => {
  if (step.value === 'done') return 'text-[color:var(--ui-success)]'
  if (step.value === 'error' || step.value === 'cancelled') return 'text-[color:var(--ui-error)]'
  if (step.value === 'paused') return 'text-[color:var(--ui-warning)]'
  if (step.value === 'review') return 'text-[color:var(--ui-info)]'
  return 'animate-spin text-primary-600 dark:text-primary-300'
})
const progressColor = computed(() => step.value === 'error' || step.value === 'cancelled' ? 'error' : step.value === 'done' ? 'success' : step.value === 'review' || step.value === 'paused' ? 'warning' : 'primary')
const canReview = computed(() => ['done', 'review'].includes(step.value) || ['done', 'review'].includes(String(task.value?.status || '')))
const canDownload = computed(() => step.value === 'done' || String(task.value?.status || '') === 'done')
const outputSummary = computed(() => {
  const mode = taskLabel(OUTPUT_MODE_LABELS, task.value?.outputMode || task.value?.output_mode, '仅译文')
  const format = taskLabel(SUBTITLE_FORMAT_LABELS, task.value?.subtitleFormat || task.value?.subtitle_format, 'SRT')
  return `${mode} · ${format}`
})

function languageLabel(value: string) {
  return LANGUAGE_OPTIONS.find(option => option.value === value)?.label || value || '自动'
}

function formatDate(value: string) {
  return formatDateTime(value, timeZone)
}

function formatLogTime(value: string) {
  return formatDateTime(value, timeZone)
}

let requestSeq = 0

async function load(silent = false) {
  const seq = ++requestSeq
  if (!silent) loading.value = true
  error.value = ''
  try {
    const res: any = await $fetch(`/api/tasks/${taskId}`)
    if (seq !== requestSeq) return
    task.value = res?.task || null
    if (!task.value) throw new Error('任务不存在')
    const logsRes: any = await $fetch(`/api/tasks/${taskId}/logs`).catch(() => ({ logs: [] }))
    if (seq !== requestSeq) return
    logs.value = Array.isArray(logsRes?.logs) ? logsRes.logs.slice(-40).reverse() : []
    if (terminal.value) stopPolling()
  } catch (e: any) {
    if (seq !== requestSeq) return
    error.value = e?.data?.message || e?.message || '无法加载任务详情'
    stopPolling()
  } finally {
    if (seq === requestSeq && !silent) loading.value = false
  }
}

async function refreshAll() {
  refreshing.value = true
  await load(true)
  refreshing.value = false
  if (!error.value && !terminal.value) startPolling()
}

function startPolling() {
  if (pollTimer) return
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void load(true)
  }, 3000)
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
}

async function pauseTask() {
  if (actionLoading.value) return
  actionLoading.value = 'pause'
  try {
    await $fetch(`/api/tasks/${taskId}/pause`, { method: 'POST' })
    toast.add({ title: '已发送暂停请求', description: '当前阶段处理完成后会暂停。', color: 'warning' })
    await load(true)
  } catch (e: any) {
    toast.add({ title: '暂停失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
  } finally {
    actionLoading.value = ''
  }
}

async function resumeTask() {
  if (actionLoading.value) return
  actionLoading.value = 'resume'
  try {
    await $fetch(`/api/tasks/${taskId}/resume`, { method: 'POST' })
    toast.add({ title: '任务已恢复', color: 'success' })
    await load(true)
    startPolling()
  } catch (e: any) {
    toast.add({ title: '恢复失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
  } finally {
    actionLoading.value = ''
  }
}

async function cancelTask() {
  if (actionLoading.value) return
  const confirmed = await confirm({
    title: '取消当前任务？',
    description: '已完成的内容会保留，但任务不会继续执行。',
    confirmLabel: '取消任务',
    cancelLabel: '继续等待',
    color: 'warning'
  })
  if (!confirmed) return
  actionLoading.value = 'cancel'
  try {
    await $fetch(`/api/tasks/${taskId}/cancel`, { method: 'POST' })
    toast.add({ title: '任务已取消', color: 'success' })
    await load(true)
  } catch (e: any) {
    toast.add({ title: '取消失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
  } finally {
    actionLoading.value = ''
  }
}

function downloadResult() {
  window.location.assign(`/api/tasks/${taskId}/download`)
}

function openReview() {
  void navigateTo(`/touch/review/${taskId}`)
}

onMounted(async () => {
  await load()
  if (!error.value && !terminal.value) startPolling()
})

onBeforeUnmount(stopPolling)
</script>
