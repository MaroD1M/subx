import { clientWarn } from '../utils/clientLog'

const ASR_POLL_MS = 8_000

export function useTaskAsrDetails(task: Ref<any>, taskId: string, activeTab: Ref<string>) {
  const asrLoading = ref(false)
  const asrError = ref('')
  const asrRun = ref<any>(null)
  const asrPartial = ref<any>(null)
  const asrSegments = ref<any[]>([])
  let asrPollTimer: ReturnType<typeof setInterval> | null = null
  let asrRequestId = 0

  const isTerminalTask = computed(() => ['done', 'error', 'cancelled', 'review'].includes(String(task.value.step || '')))

  const asrPartialStatusText = computed(() => {
    if (asrRun.value) return '识别完成'
    if (task.value.pauseRequested && task.value.step !== 'paused') return '暂停中，等待当前分段完成'
    if (task.value.step === 'paused') return '语音识别已暂停'
    if (isTerminalTask.value) return '语音识别已结束'
    if (task.value.step === 'extracting_audio') return '正在准备音频'
    return '语音识别进行中'
  })

  function canLoadAsrDetails() {
    return ['asr', 'ocr'].includes(task.value.sourceType)
      || ['extracting_audio', 'transcribing', 'paused'].includes(String(task.value.step || ''))
  }

  function shouldPollAsrDetails() {
    if (activeTab.value !== 'asr') return false
    if (!canLoadAsrDetails()) return false
    return ['extracting_audio', 'transcribing'].includes(String(task.value.step || ''))
  }

  function stopAsrPolling() {
    if (asrPollTimer) {
      clearInterval(asrPollTimer)
      asrPollTimer = null
    }
  }

  function startAsrPolling() {
    stopAsrPolling()
    if (!shouldPollAsrDetails()) return
    asrPollTimer = setInterval(() => {
      if (document.hidden) return
      if (!shouldPollAsrDetails()) {
        stopAsrPolling()
        return
      }
      void loadAsrDetails(true)
    }, ASR_POLL_MS)
  }

  async function loadAsrDetails(silent = false) {
    if (!canLoadAsrDetails() || (silent && asrLoading.value)) return
    const requestId = ++asrRequestId
    if (!silent) asrLoading.value = true
    asrError.value = ''
    try {
      const result: any = await $fetch(`/api/tasks/${taskId}/asr`)
      if (requestId !== asrRequestId) return
      asrRun.value = result?.run || null
      asrPartial.value = result?.partial || null
      asrSegments.value = result?.segments || []
    } catch (e: any) {
      if (requestId !== asrRequestId) return
      asrError.value = e?.data?.message || e?.message || '无法加载 ASR 识别结果'
      if (!silent) clientWarn('Task', 'Failed to load ASR details', e)
    } finally {
      if (requestId === asrRequestId && !silent) asrLoading.value = false
    }
  }

  watch(activeTab, (tab) => {
    if (tab === 'asr') {
      void loadAsrDetails()
      startAsrPolling()
    } else {
      stopAsrPolling()
    }
  })

  watch(() => [task.value.step, task.value.sourceType], () => {
    if (activeTab.value !== 'asr') return
    if (canLoadAsrDetails()) void loadAsrDetails(true)
    if (shouldPollAsrDetails()) startAsrPolling()
    else stopAsrPolling()
  })

  return {
    asrLoading,
    asrError,
    asrRun,
    asrPartial,
    asrSegments,
    asrPartialStatusText,
    loadAsrDetails,
    startAsrPolling,
    stopAsrPolling,
    canLoadAsrDetails,
    shouldPollAsrDetails
  }
}
