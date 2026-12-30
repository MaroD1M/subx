import { computed, reactive, ref, type Ref } from 'vue'
import { diffReviewEntries, type ReviewDiffRow } from '~~/shared/reviewDiff'
import {
  buildAbRequestBody,
  extractVersionEntries,
  normalizeVersionsResponse,
  resolveVersionTarget
} from '~~/shared/reviewVersionFlow'

interface ReviewVersionFlowOptions {
  taskId: string
  toast: { add: (options: any) => void }
  reviewBusy: Ref<boolean>
  currentEntries: Ref<any[]>
  ensureAllSaved: (action: string) => Promise<boolean>
  ensureNoActiveReviewJob: (action: string) => Promise<boolean>
  confirm: (options: any) => Promise<boolean>
  loadReview: () => Promise<void> | void
  loadPreview: () => Promise<void> | void
  refreshProofreadCacheState: () => Promise<void> | void
  waitForReviewJob: (jobId: string) => Promise<any>
  isCancelledPollError: (error: any) => boolean
  formatDate: (value: string | undefined) => string
}

export function useReviewVersionFlow(options: ReviewVersionFlowOptions) {
  const {
    taskId,
    toast,
    reviewBusy,
    currentEntries,
    ensureAllSaved,
    ensureNoActiveReviewJob,
    confirm,
    loadReview,
    loadPreview,
    refreshProofreadCacheState,
    waitForReviewJob,
    isCancelledPollError,
    formatDate
  } = options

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
  const currentCompareEntries = computed(() => currentEntries.value.map(entry => ({
    subtitleId: entry.subtitleId,
    originalText: entry.originalText,
    translatedText: entry.translatedText,
    finalText: entry.finalText,
    startTime: entry.startTime,
    endTime: entry.endTime
  })))
  const diffRows = computed<ReviewDiffRow[]>(() => diffReviewEntries(compareEntriesA.value, compareEntriesB.value))

  async function loadVersions() {
    versionsLoading.value = true
    try {
      const response: any = await $fetch(`/api/tasks/${taskId}/versions`)
      versions.value = normalizeVersionsResponse(response)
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
    const resolved = resolveVersionTarget(target)
    if (resolved === null) return []
    if (resolved === 'current') return currentCompareEntries.value
    if (versionCache.value[resolved]) return versionCache.value[resolved]!
    const response: any = await $fetch(`/api/tasks/${taskId}/versions/${resolved}`)
    const entries = extractVersionEntries(response)
    versionCache.value[resolved] = entries
    return entries
  }

  const compareRequestSeq = { a: 0, b: 0 }
  const comparePendingSides = new Set<'a' | 'b'>()

  async function loadCompareSide(side: 'a' | 'b') {
    const target = side === 'a' ? compareA.value : compareB.value
    const requestId = ++compareRequestSeq[side]
    comparePendingSides.add(side)
    compareLoading.value = true
    try {
      const result = await entriesForVersion(target)
      if (requestId !== compareRequestSeq[side]) return
      if (side === 'a') compareEntriesA.value = result
      else compareEntriesB.value = result
    } catch (error: any) {
      if (requestId !== compareRequestSeq[side]) return
      toast.add({ title: '版本内容加载失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
    } finally {
      if (requestId === compareRequestSeq[side]) {
        comparePendingSides.delete(side)
        compareLoading.value = comparePendingSides.size > 0
      }
    }
  }

  function applyDiffRow(row: ReviewDiffRow, side: 'a' | 'b') {
    const entry = currentEntries.value.find(item => String(item.subtitleId) === row.subtitleId)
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
        body: buildAbRequestBody(abForm)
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

  return {
    versionsOpen,
    versionsLoading,
    versionSaving,
    versions,
    versionCache,
    compareA,
    compareB,
    compareLoading,
    compareEntriesA,
    compareEntriesB,
    abOpen,
    abStarting,
    abSourceItems,
    abForm,
    versionOptions,
    currentCompareEntries,
    diffRows,
    loadVersions,
    openVersions,
    entriesForVersion,
    loadCompareSide,
    applyDiffRow,
    applyAllFromDiff,
    applyVersion,
    saveCurrentVersion,
    startAb
  }
}
