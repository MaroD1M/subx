import { computed, ref } from 'vue'
import {
  normalizeRetranslateJobs,
  summarizeRetranslateJob,
  summarizeRetranslateRequest
} from '~~/shared/reviewVersionFlow'

interface ReviewRetranslateFlowOptions {
  taskId: string
  toast: { add: (options: any) => void }
  confirm: (options: any) => Promise<boolean>
  ensureAllSaved: (action: string) => Promise<boolean>
  refreshEntriesAfterRetranslate: (affectedIds: string[]) => Promise<void> | void
  loadPreview: () => Promise<void> | void
  refreshProofreadCacheState: () => Promise<void> | void
  getOutputMode: () => string
}

export function useReviewRetranslateFlow(options: ReviewRetranslateFlowOptions) {
  const {
    taskId,
    toast,
    confirm,
    ensureAllSaved,
    refreshEntriesAfterRetranslate,
    loadPreview,
    refreshProofreadCacheState,
    getOutputMode
  } = options

  const retranslating = ref(false)
  const retranslatingSingleId = ref('')
  const retranslateProgress = ref<{ completed: number, total: number } | null>(null)
  const retranslateBusy = computed(() => retranslating.value || Boolean(retranslatingSingleId.value))
  let reviewPollGeneration = 0

  function cancelPolling() {
    reviewPollGeneration += 1
  }

  async function ensureSavedBeforeRetranslate() {
    if (!(await ensureAllSaved('重译'))) {
      throw new Error('当前修改尚未保存完成，已取消重译')
    }
  }

  async function confirmOriginalTranslation(action: string) {
    if (getOutputMode() !== 'original') return true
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

  // 后端会把同一任务的请求合并到排队中的 job，并可能返回一个包含更多 ID 的
  // 既有 job；因此等待结束后要同时刷新本次请求的 ID 和 job 结果里的 ID。
  async function retranslateIds(subtitleIds: string[]) {
    if (!subtitleIds.length) return
    retranslateProgress.value = { completed: 0, total: 0 }
    try {
      const response: any = await $fetch(`/api/tasks/${taskId}/review-retranslate`, {
        method: 'POST',
        body: { subtitleIds }
      })
      const job = response?.job
      if (!job?.id) throw new Error('未能创建后台重译任务')
      const requestSummary = summarizeRetranslateRequest(job, subtitleIds)
      const acceptedCount = requestSummary.acceptedCount
      const merged = requestSummary.merged
      toast.add({
        title: '重译任务已进入后台',
        description: merged
          ? `已合并/排队，共 ${acceptedCount} 条字幕正在重译（本次提交 ${requestSummary.requestedCount} 条），离开页面也会继续执行。`
          : `${acceptedCount} 条字幕正在重译，离开页面也会继续执行。`,
        color: 'info'
      })
      const completedJob: any = await waitForReviewJob(job.id)
      const result = summarizeRetranslateJob(completedJob, subtitleIds)
      await Promise.all([refreshEntriesAfterRetranslate(result.affectedIds), loadPreview(), refreshProofreadCacheState()])
      const processed = result.processed
      const missingCount = result.missingCount
      const failedCount = result.failedCount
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

  async function resumeActiveReviewJob() {
    try {
      const { active, failed } = normalizeRetranslateJobs(await fetchRecentReviewJobs())
      if (!active.length) {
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
      let failedCount = 0
      for (const job of active) {
        retranslateProgress.value = { completed: Number(job.completed || 0), total: Number(job.total || 0) }
        try {
          const completedJob: any = await waitForReviewJob(job.id)
          const result = summarizeRetranslateJob(completedJob, [])
          for (const entry of result.resultEntries) affectedIds.add(String(entry.subtitleId))
          completedCount += result.processed
        } catch (error: any) {
          if (isCancelledPollError(error)) throw error
          failedCount += 1
          toast.add({ title: '后台任务未完成', description: error?.data?.message || error?.message || '请稍后刷新核对页查看结果', color: 'warning' })
        }
      }
      await Promise.all([refreshEntriesAfterRetranslate(Array.from(affectedIds)), loadPreview(), refreshProofreadCacheState()])
      if (completedCount === 0 && failedCount > 0) {
        toast.add({ title: '后台重译未完成', description: '没有字幕成功更新，请稍后刷新核对页查看结果。', color: 'warning' })
      } else {
        toast.add({ title: `后台重译已完成 ${completedCount} 条字幕`, description: '当前译文和最终导出已更新。', color: 'success' })
      }
    } catch (error: any) {
      if (!isCancelledPollError(error)) toast.add({ title: '后台重译未完成', description: error?.data?.message || error?.message || '请稍后刷新核对页查看结果', color: 'warning' })
    } finally {
      retranslating.value = false
      retranslateProgress.value = null
    }
  }

  return {
    retranslating,
    retranslatingSingleId,
    retranslateProgress,
    retranslateBusy,
    cancelPolling,
    ensureSavedBeforeRetranslate,
    confirmOriginalTranslation,
    confirmRetranslate,
    waitForReviewJob,
    ensureNoActiveReviewJob,
    isCancelledPollError,
    retranslateIds,
    resumeActiveReviewJob
  }
}
