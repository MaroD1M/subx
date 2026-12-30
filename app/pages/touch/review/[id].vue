<template>
  <div class="space-y-4">
    <TouchPageHeader
      eyebrow="字幕核对"
      :title="taskName"
      :description="reviewTask ? `${summary.total} 条字幕 · 修改后请保存或导出` : taskId"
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
          :loading="loading"
          aria-label="重新加载字幕"
          title="重新加载"
          @click="refreshWithConfirm"
        />
      </template>
    </TouchPageHeader>

    <div v-if="loading && !entries.length" class="space-y-3">
      <div class="touch-section space-y-2">
        <div class="skeleton h-12 w-full" />
        <div class="skeleton h-10 w-48" />
      </div>
      <div v-for="index in 3" :key="index" class="touch-section space-y-2">
        <div class="skeleton h-5 w-32" />
        <div class="skeleton h-20 w-full" />
        <div class="skeleton h-24 w-full" />
      </div>
    </div>

    <div v-else-if="error && !entries.length" class="app-info-banner app-info-error flex-col items-stretch gap-3 p-4">
      <p class="break-all">{{ error }}</p>
      <UButton label="重试" icon="i-lucide-refresh-cw" size="md" color="error" variant="soft" class="self-start" @click="load" />
    </div>

    <template v-else>
      <section class="touch-section space-y-3">
        <div class="relative">
          <UIcon name="i-lucide-search" class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
          <input
            v-model="searchQuery"
            type="search"
            class="touch-field pl-10"
            placeholder="搜索原文 / 译文 / 编号"
            aria-label="搜索字幕内容"
            autocomplete="off"
          >
        </div>
        <TouchSegmented
          v-model="filterMode"
          :items="filterItems"
          label="字幕筛选"
        />
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
          <span>共 {{ entries.length }} 条 · 当前显示 {{ filteredEntries.length }} 条</span>
          <span v-if="dirtyCount" class="app-pill app-pill-primary">待保存 {{ dirtyCount }}</span>
        </div>
      </section>

      <div v-if="!entries.length" class="touch-section py-10 text-center">
        <UIcon name="i-lucide-inbox" class="mx-auto h-9 w-9 text-gray-300 dark:text-gray-600" />
        <p class="mt-3 text-sm font-semibold">该任务没有可核对的字幕</p>
        <p class="app-caption mt-1">任务可能尚未完成，或没有生成字幕内容。</p>
      </div>

      <div v-else-if="!filteredEntries.length" class="touch-section py-10 text-center">
        <UIcon name="i-lucide-filter-x" class="mx-auto h-9 w-9 text-gray-300 dark:text-gray-600" />
        <p class="mt-3 text-sm font-semibold">当前筛选下没有字幕</p>
        <UButton label="重置筛选" size="md" color="neutral" variant="soft" class="mt-4" @click="resetFilters" />
      </div>

      <template v-else>
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
        <article
          v-for="entry in pagedEntries"
          :key="entry.subtitleId"
          class="touch-section space-y-3"
          :class="entry.dirty ? 'ring-1 ring-primary-300 dark:ring-primary-700' : ''"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono text-xs font-semibold text-gray-500 dark:text-gray-400">#{{ entry.subtitleId }}</span>
              <UBadge size="sm" :color="reviewStatusColor(entry.reviewStatus)" variant="subtle">{{ reviewStatusLabel(entry.reviewStatus) }}</UBadge>
              <span v-if="entry.asrConfidence != null" class="app-pill" :class="Number(entry.asrConfidence) < 0.6 ? 'app-pill-warning' : 'app-pill-success'">ASR {{ Math.round(Number(entry.asrConfidence) * 100) }}%</span>
              <span v-if="entry.qualityScore != null" class="app-pill" :class="Number(entry.qualityScore) < qualityThreshold ? 'app-pill-warning' : 'app-pill-success'">质量 {{ Math.round(Number(entry.qualityScore) * 100) }}%</span>
              <span v-if="entry.dirty" class="app-pill app-pill-primary">待保存</span>
            </div>
            <span class="shrink-0 text-right font-mono text-[11px] leading-4 text-gray-500 dark:text-gray-400">
              {{ entry.startTime }}<br>{{ entry.endTime }}
            </span>
          </div>

          <div v-if="entry.reviewReasons?.length || entry.qualityIssues?.length" class="flex flex-wrap gap-1.5">
            <span v-for="reason in entry.reviewReasons" :key="reason" class="app-pill app-pill-warning">{{ reviewReasonLabel(reason) }}</span>
            <span v-for="issue in entry.qualityIssues" :key="`quality-${issue}`" class="app-pill app-pill-error">{{ qualityIssueLabel(issue) }}</span>
          </div>

          <div class="rounded-xl bg-gray-50/80 p-3 dark:bg-gray-900/40">
            <p class="app-stat-label">原文</p>
            <p class="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-gray-800 dark:text-gray-100">{{ entry.originalText || '—' }}</p>
          </div>

          <div class="rounded-xl bg-gray-50/80 p-3 dark:bg-gray-900/40">
            <p class="app-stat-label">AI 当前译文</p>
            <p class="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-gray-700 dark:text-gray-200">{{ entry.translatedText || '—' }}</p>
          </div>

          <div class="space-y-1.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="text-xs font-semibold text-primary-700 dark:text-primary-300" :for="`touch-final-${entry.subtitleId}`">最终导出</label>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  class="min-h-10 rounded-lg px-3 text-xs font-medium text-primary-700 active:bg-primary-50 dark:text-primary-300 dark:active:bg-primary-950/30"
                  @click="restoreTranslated(entry)"
                >
                  恢复译文
                </button>
                <button
                  type="button"
                  class="min-h-10 rounded-lg px-3 text-xs font-medium text-gray-600 active:bg-gray-100 dark:text-gray-300 dark:active:bg-gray-800"
                  @click="useOriginal(entry)"
                >
                  使用原文
                </button>
              </div>
            </div>
            <textarea
              :id="`touch-final-${entry.subtitleId}`"
              class="touch-field min-h-[5.5rem] resize-y leading-6"
              :value="entry.finalText"
              rows="3"
              placeholder="此列内容会写入最终字幕文件"
              :aria-label="`最终导出 #${entry.subtitleId}`"
              @input="updateFinalText(entry, ($event.target as HTMLTextAreaElement).value)"
            />
          </div>
        </article>
        </div>

        <div v-if="totalPages > 1" class="flex items-center justify-between gap-2 pt-1">
          <UButton label="上一页" icon="i-lucide-chevron-left" size="md" color="neutral" variant="soft" class="min-h-11" :disabled="page <= 1" @click="page = Math.max(1, page - 1)" />
          <span class="text-xs text-gray-500 dark:text-gray-400">第 {{ page }} / {{ totalPages }} 页</span>
          <UButton label="下一页" icon="i-lucide-chevron-right" size="md" color="neutral" variant="soft" class="min-h-11" :disabled="page >= totalPages" @click="page = Math.min(totalPages, page + 1)" />
        </div>
      </template>

      <section class="touch-section space-y-2">
        <p class="text-xs font-medium text-gray-600 dark:text-gray-300">需要更高级的操作？</p>
        <UButton
          label="在桌面端打开 AI 校对、版本对比与高级导出"
          icon="i-lucide-monitor"
          size="md"
          color="neutral"
          variant="soft"
          class="w-full justify-start"
          :to="`/review/${taskId}?desktop=1`"
        />
      </section>

      <div class="touch-action-bar space-y-2">
        <div class="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
          <span>{{ dirtyCount ? `有 ${dirtyCount} 条修改待保存` : '所有修改已保存' }}</span>
          <span v-if="summary.needsReview">需处理 {{ summary.needsReview }} 条</span>
        </div>
        <div class="flex gap-2">
          <UButton
            label="保存修改"
            icon="i-lucide-save"
            size="lg"
            color="neutral"
            variant="soft"
            class="min-h-12 flex-1 justify-center"
            :loading="saving"
            :disabled="dirtyCount === 0 || saving || exporting"
            @click="saveChanges(true)"
          />
          <UButton
            label="导出结果"
            icon="i-lucide-download"
            size="lg"
            color="primary"
            class="min-h-12 flex-1 justify-center"
            :loading="exporting"
            :disabled="saving || exporting"
            @click="exportReviewed"
          />
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { matchesReviewContentFilter, matchesReviewSearch } from '~~/shared/reviewFilters'
import { qualityIssueLabel, reviewReasonLabel, reviewStatusColor, reviewStatusLabel } from '~~/shared/reviewLabels'
import TouchPageHeader from '../../../components/touch/TouchPageHeader.vue'
import TouchSegmented from '../../../components/touch/TouchSegmented.vue'

useHead({ title: '字幕核对 - SubX 触控端' })

const route = useRoute()
const taskId = String(route.params.id || '')
const toast = useToast()
const { confirm } = useConfirm()
const { data: appConfig } = await useAppConfigData()
const loading = ref(true)
const error = ref('')
const reviewTask = ref<any>(null)
const entries = ref<any[]>([])
const summary = ref<Record<string, any>>({ total: 0, needsReview: 0, edited: 0 })
const searchQuery = ref('')
const filterMode = ref<'all' | 'needs' | 'untranslated' | 'dirty'>('all')
const page = ref(1)
const pageSize = 30
const saving = ref(false)
const exporting = ref(false)
const NEEDS_STATUSES = new Set(['needs_review', 'fallback_original', 'missing'])
const qualityThreshold = computed(() => Number(appConfig.value?.qualityScoreThreshold ?? 0.7))

const taskName = computed(() => {
  const path = String(reviewTask.value?.filePath || '')
  return path.split('/').pop() || '字幕核对'
})

const dirtyCount = computed(() => entries.value.filter(entry => entry.dirty).length)
const needsCount = computed(() => entries.value.filter(entry => matchesReviewContentFilter(entry, 'needs_attention', { qualityThreshold: qualityThreshold.value })).length)
const untranslatedCount = computed(() => entries.value.filter(entry => matchesReviewContentFilter(entry, 'untranslated')).length)
const filterItems = computed(() => [
  { label: '全部', value: 'all' },
  { label: `需处理 (${needsCount.value})`, value: 'needs' },
  { label: `未翻译 (${untranslatedCount.value})`, value: 'untranslated' },
  { label: `待保存 (${dirtyCount.value})`, value: 'dirty' }
])

const filteredEntries = computed(() => {
  return entries.value.filter((entry) => {
    if (filterMode.value === 'needs' && !matchesReviewContentFilter(entry, 'needs_attention', { qualityThreshold: qualityThreshold.value })) return false
    if (filterMode.value === 'untranslated' && !matchesReviewContentFilter(entry, 'untranslated')) return false
    if (filterMode.value === 'dirty' && !entry.dirty) return false
    return matchesReviewSearch(entry, searchQuery.value)
  })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredEntries.value.length / pageSize)))
const pagedEntries = computed(() => {
  const start = (page.value - 1) * pageSize
  return filteredEntries.value.slice(start, start + pageSize)
})

watch([searchQuery, filterMode], () => { page.value = 1 })
watch(totalPages, (total) => { if (page.value > total) page.value = total })

function resetFilters() {
  searchQuery.value = ''
  filterMode.value = 'all'
  page.value = 1
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const res: any = await $fetch(`/api/tasks/${taskId}/review`)
    reviewTask.value = res.task || null
    entries.value = (Array.isArray(res.entries) ? res.entries : []).map((entry: any) => ({
      ...entry,
      dirty: false
    }))
    summary.value = res.summary || { total: entries.value.length, needsReview: 0, edited: 0 }
    page.value = 1
  } catch (e: any) {
    error.value = e?.data?.message || e?.message || '无法加载核对数据'
    entries.value = []
  } finally {
    loading.value = false
  }
}

function updateFinalText(entry: any, value: string) {
  if (String(entry.finalText ?? '') === String(value ?? '')) return
  entry.finalText = value
  entry.edited = true
  entry.reviewStatus = 'edited'
  entry.dirty = true
}

function restoreTranslated(entry: any) {
  const next = String(entry.translatedText ?? entry.originalText ?? '')
  entry.finalText = next
  entry.edited = true
  entry.reviewStatus = NEEDS_STATUSES.has(String(entry.reviewStatus || '')) ? entry.reviewStatus : 'edited'
  entry.dirty = true
}

function useOriginal(entry: any) {
  updateFinalText(entry, String(entry.originalText || ''))
}

function recomputeSummary() {
  summary.value = {
    total: entries.value.length,
    needsReview: entries.value.filter(entry => NEEDS_STATUSES.has(String(entry.reviewStatus || ''))).length,
    edited: entries.value.filter(entry => entry.edited).length
  }
}

async function saveChanges(showToast = true) {
  const dirty = entries.value.filter(entry => entry.dirty)
  if (!dirty.length) return true
  if (saving.value) return false
  saving.value = true
  try {
    await $fetch(`/api/tasks/${taskId}/review`, {
      method: 'PATCH',
      body: {
        entries: dirty.map(entry => ({
          subtitleId: String(entry.subtitleId),
          finalText: entry.finalText,
          reviewStatus: entry.reviewStatus || 'edited',
          edited: true
        }))
      }
    })
    for (const entry of dirty) entry.dirty = false
    recomputeSummary()
    if (showToast) toast.add({ title: '已保存', description: `已保存 ${dirty.length} 条修改`, color: 'success' })
    return true
  } catch (e: any) {
    if (showToast) toast.add({ title: '保存失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
    return false
  } finally {
    saving.value = false
  }
}

async function exportReviewed() {
  if (exporting.value) return
  const saved = await saveChanges(false)
  if (!saved) return
  exporting.value = true
  try {
    const task = reviewTask.value || {}
    await $fetch(`/api/tasks/${taskId}/review-export`, {
      method: 'POST',
      body: {
        subtitleFormat: task.subtitleFormat,
        outputMode: task.outputMode,
        subtitleStylePreset: task.subtitleStylePreset,
        subtitleStyle: task.subtitleStyle,
        bilingualLayout: task.bilingualLayout
      }
    })
    toast.add({ title: '导出成功', description: '字幕文件已写入媒体目录', color: 'success' })
    await navigateTo('/touch/history')
  } catch (e: any) {
    toast.add({ title: '导出失败', description: e?.data?.message || e?.message || '请稍后重试', color: 'error' })
  } finally {
    exporting.value = false
  }
}

async function refreshWithConfirm() {
  if (dirtyCount.value > 0) {
    const ok = await confirm({
      title: '重新加载字幕核对？',
      description: `当前有 ${dirtyCount.value} 条未保存修改，重新加载后会丢失。`,
      confirmLabel: '放弃修改并刷新',
      color: 'warning'
    })
    if (!ok) return
  }
  await load()
}

function handleBeforeUnload(event: BeforeUnloadEvent) {
  if (!dirtyCount.value) return
  event.preventDefault()
  event.returnValue = ''
}

onBeforeRouteLeave(async () => {
  if (dirtyCount.value <= 0) return true
  return await confirm({
    title: '离开字幕核对？',
    description: '当前有未保存修改，离开后会丢失本次编辑。',
    confirmLabel: '放弃修改并离开',
    color: 'warning'
  })
})

onMounted(() => {
  window.addEventListener('beforeunload', handleBeforeUnload)
  void load()
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', handleBeforeUnload)
})
</script>
