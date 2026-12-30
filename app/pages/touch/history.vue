<template>
  <div class="space-y-4">
    <TouchPageHeader
      title="翻译历史"
      description="查看任务进度，进入任务详情或字幕核对"
      hide-back
    >
      <template #actions>
        <UButton
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="soft"
          size="md"
          class="h-11 w-11 justify-center"
          :loading="loading"
          aria-label="刷新历史"
          title="刷新"
          @click="load()"
        />
      </template>
    </TouchPageHeader>

    <section class="touch-section space-y-3">
      <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_180px]">
        <div class="relative">
          <UIcon name="i-lucide-search" class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
          <input
            v-model="searchQuery"
            type="search"
            class="touch-field pl-10"
            placeholder="搜索文件路径"
            aria-label="搜索文件路径"
            autocomplete="off"
          >
        </div>
        <select v-model="statusFilter" class="touch-field" aria-label="状态筛选">
          <option v-for="item in statusOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
        <span>共 {{ total }} 条记录</span>
        <button v-if="searchQuery || statusFilter !== 'all'" type="button" class="min-h-11 rounded-lg px-3 font-medium text-primary-700 active:bg-primary-50 dark:text-primary-300 dark:active:bg-primary-950/30" @click="clearFilters">清空筛选</button>
      </div>
    </section>

    <div v-if="loading && !tasks.length" class="space-y-3">
      <div v-for="index in 3" :key="index" class="touch-section space-y-3">
        <div class="skeleton h-5 w-2/3" />
        <div class="skeleton h-4 w-1/2" />
        <div class="skeleton h-10 w-32" />
      </div>
    </div>

    <div v-else-if="error && !tasks.length" class="app-info-banner app-info-error flex-col items-stretch gap-3 p-4">
      <p class="break-all">{{ error }}</p>
      <UButton label="重试" icon="i-lucide-refresh-cw" size="md" color="error" variant="soft" class="self-start" @click="load()" />
    </div>

    <div v-else-if="!tasks.length" class="touch-section py-10 text-center">
      <UIcon name="i-lucide-inbox" class="mx-auto h-9 w-9 text-gray-300 dark:text-gray-600" />
      <p class="mt-3 text-sm font-semibold">{{ searchQuery || statusFilter !== 'all' ? '当前筛选下暂无任务' : '还没有翻译任务' }}</p>
      <p class="app-caption mt-1">{{ searchQuery || statusFilter !== 'all' ? '调整筛选条件后再试。' : '在文件页选择视频或字幕开始第一个任务。' }}</p>
      <UButton label="去选择文件" icon="i-lucide-file-video-2" size="md" color="primary" variant="soft" to="/touch" class="mt-4" />
    </div>

    <template v-else>
      <div v-if="error" class="app-info-banner app-info-error flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p class="min-w-0 break-all text-xs">刷新失败：{{ error }}</p>
        <UButton label="重试" icon="i-lucide-refresh-cw" size="sm" color="error" variant="soft" @click="load()" />
      </div>
      <div class="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start">
        <article v-for="task in tasks" :key="task.taskId" class="touch-section space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="break-all text-sm font-semibold text-gray-900 dark:text-gray-100">{{ fileName(task.filePath) }}</p>
              <p class="app-meta mt-1">{{ task.rootName || '默认媒体库' }} · {{ formatDate(task.createdAt) }}</p>
            </div>
            <AppStatusBadge :status="badgeStatus(task)" :label="statusBadgeLabel(task)" class="shrink-0" />
          </div>

          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
            <span>{{ taskLabel(OUTPUT_MODE_LABELS, task.outputMode, '仅译文') }}</span>
            <span aria-hidden="true">·</span>
            <span>{{ taskLabel(SUBTITLE_FORMAT_LABELS, task.subtitleFormat || task.subtitle_format, 'SRT') }}</span>
            <span aria-hidden="true">·</span>
            <span>{{ targetLanguageLabel(task.targetLanguage) }}</span>
            <template v-if="task.batchName">
              <span aria-hidden="true">·</span>
              <span class="truncate">{{ task.batchName }}</span>
            </template>
          </div>

          <div v-if="isActiveStatus(task.status) || task.status === 'paused'" class="space-y-1.5">
            <div class="flex items-center justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
              <span class="min-w-0 truncate">{{ task.stepMessage || '处理中' }}</span>
              <span class="shrink-0 font-medium tabular-nums">{{ task.progress }}%</span>
            </div>
            <div class="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
              <div class="h-full rounded-full bg-primary-500 transition-all" :style="{ width: `${task.progress}%` }" />
            </div>
          </div>
          <p v-else-if="task.error" class="line-clamp-2 break-words text-xs text-[color:var(--ui-error)]">{{ task.error }}</p>

          <div class="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
            <UButton
              label="任务详情"
              icon="i-lucide-eye"
              size="md"
              color="neutral"
              variant="soft"
              class="min-h-11"
              :to="`/touch/task/${task.taskId}`"
            />
            <UButton
              v-if="task.reviewAvailable"
              label="字幕核对"
              icon="i-lucide-list-checks"
              size="md"
              color="primary"
              variant="soft"
              class="min-h-11"
              :to="`/touch/review/${task.taskId}`"
            />
            <UButton
              v-if="isTerminalStatus(task.status)"
              label="重新翻译"
              icon="i-lucide-refresh-cw"
              size="md"
              color="neutral"
              variant="soft"
              class="min-h-11"
              :loading="retryingTaskId === task.taskId"
              :disabled="Boolean(retryingTaskId || deletingTaskId)"
              @click="retryTask(task)"
            />
            <UButton
              v-if="isTerminalStatus(task.status)"
              label="删除"
              icon="i-lucide-trash-2"
              size="md"
              color="error"
              variant="ghost"
              class="min-h-11"
              :loading="deletingTaskId === task.taskId"
              :disabled="Boolean(retryingTaskId || deletingTaskId)"
              @click="deleteTask(task)"
            />
          </div>
        </article>
      </div>

      <div v-if="totalPages > 1" class="flex items-center justify-between gap-2 pt-1">
        <UButton label="上一页" icon="i-lucide-chevron-left" size="md" color="neutral" variant="soft" class="min-h-11" :disabled="page <= 1 || loading" @click="goPage(page - 1)" />
        <span class="text-xs text-gray-500 dark:text-gray-400">第 {{ page }} / {{ totalPages }} 页</span>
        <UButton label="下一页" trailing-icon="i-lucide-chevron-right" size="md" color="neutral" variant="soft" class="min-h-11" :disabled="page >= totalPages || loading" @click="goPage(page + 1)" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { formatDateTime } from '~~/shared/time'
import { OUTPUT_MODE_LABELS, SUBTITLE_FORMAT_LABELS, taskLabel } from '~~/shared/taskLabels'
import { LANGUAGE_OPTIONS } from '~~/shared/languages'
import { isActiveStatus, statusBadgeLabel, statusBadgeStatus } from '~~/shared/taskViewState'
import TouchPageHeader from '../../components/touch/TouchPageHeader.vue'
import { useDebouncedRef } from '../../composables/useDebouncedRef'

useHead({ title: '翻译历史 - SubX 触控端' })

const toast = useToast()
const { confirm } = useConfirm()
const timeZone = useTimeZone()
const retryingTaskId = ref('')
const deletingTaskId = ref('')
const searchQuery = ref('')
const debouncedSearch = useDebouncedRef(searchQuery, 250)
const statusFilter = ref('all')
const statusOptions = [
  { label: '全部状态', value: 'all' },
  { label: '完成', value: 'done' },
  { label: '待核对', value: 'review' },
  { label: '失败', value: 'error' },
  { label: '取消', value: 'cancelled' },
  { label: '排队中', value: 'queued' },
  { label: '翻译中', value: 'translating' },
  { label: '已暂停', value: 'paused' },
  { label: '自动重试', value: 'retrying' }
]
const tasks = ref<any[]>([])
const total = ref(0)
const totalPages = ref(1)
const page = ref(1)
const pageSize = 20
const loading = ref(true)
const error = ref('')
let requestSeq = 0
let timer: ReturnType<typeof setInterval> | null = null

function fileName(path: string) {
  const text = String(path || '')
  return text.split('/').pop() || text
}

function badgeStatus(task: any) {
  return String(statusBadgeStatus(task) || task?.status || '')
}

function formatDate(value: string) {
  return formatDateTime(value, timeZone)
}

function targetLanguageLabel(value: string) {
  return LANGUAGE_OPTIONS.find(option => option.value === value)?.label || value || '自动'
}

async function load(silent = false) {
  const seq = ++requestSeq
  if (!silent) loading.value = true
  error.value = ''
  try {
    const res: any = await $fetch('/api/tasks', {
      query: {
        page: page.value,
        pageSize,
        status: statusFilter.value === 'all' ? undefined : statusFilter.value,
        q: debouncedSearch.value.trim() || undefined
      }
    })
    if (seq !== requestSeq) return
    tasks.value = Array.isArray(res?.tasks) ? res.tasks : []
    total.value = Number(res?.total || 0)
    const nextPages = Math.max(1, Number(res?.totalPages || Math.ceil(total.value / pageSize) || 1))
    totalPages.value = nextPages
    if (page.value > nextPages) {
      page.value = nextPages
      return
    }
  } catch (e: any) {
    if (seq !== requestSeq) return
    error.value = e?.data?.message || e?.message || '无法加载任务列表'
    if (!silent) toast.add({ title: '加载失败', description: error.value, color: 'error' })
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

function isTerminalStatus(status: unknown) {
  return ['done', 'error', 'cancelled', 'review'].includes(String(status || ''))
}

async function retryTask(task: any) {
  if (!(await confirm({
    title: '重新翻译这个任务？',
    description: String(task?.sourceType || '') === 'asr'
      ? '将复用已有语音识别结果，只重新翻译；可能产生额外模型费用。'
      : '将创建新任务并重新调用翻译模型，可能产生额外费用。',
    confirmLabel: '重新翻译',
    color: 'warning'
  }))) return
  retryingTaskId.value = String(task?.taskId || '')
  try {
    const res: any = await $fetch('/api/task', {
      method: 'POST',
      body: { retryTaskId: task?.taskId, forceAsrRefresh: false }
    })
    toast.add({ title: '已重新加入队列', color: 'success' })
    if (res?.taskId) await navigateTo(`/touch/task/${res.taskId}`)
    else await load()
  } catch (e: any) {
    toast.add({ title: '重试失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
  } finally {
    retryingTaskId.value = ''
  }
}

async function deleteTask(task: any) {
  if (!(await confirm({
    title: '删除这条历史记录？',
    description: '任务记录、日志和核对数据会被删除，此操作不可撤销。',
    confirmLabel: '删除记录',
    color: 'error'
  }))) return
  deletingTaskId.value = String(task?.taskId || '')
  try {
    await $fetch(`/api/tasks/${task.taskId}`, { method: 'DELETE' })
    toast.add({ title: '删除成功', color: 'success' })
    await load()
  } catch (e: any) {
    toast.add({ title: '删除失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
  } finally {
    deletingTaskId.value = ''
  }
}

function clearFilters() {
  searchQuery.value = ''
  statusFilter.value = 'all'
  page.value = 1
}

function goPage(next: number) {
  page.value = Math.min(totalPages.value, Math.max(1, next))
}

watch([debouncedSearch, statusFilter], () => {
  page.value = 1
  void load()
})

watch(page, () => { void load() })

onMounted(() => {
  void load()
  timer = setInterval(() => {
    if (document.visibilityState !== 'visible' || loading.value) return
    if (tasks.value.some(task => isActiveStatus(task.status))) void load(true)
  }, 4000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  timer = null
})
</script>
