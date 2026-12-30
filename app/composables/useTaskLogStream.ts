import { formatClock as formatClockInZone } from '~~/shared/time'

export interface TaskLogView {
  id?: number
  type: 'info' | 'error'
  message: string
  timestamp: string
  category?: 'system' | 'translation' | 'export' | 'error' | 'process'
}

export type TaskLogConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'history-only' | 'idle'

interface UseTaskLogStreamOptions {
  task: Ref<any>
  taskId: string | null
  timeZone: string
}

export function useTaskLogStream(options: UseTaskLogStreamOptions) {
  const { task, taskId, timeZone } = options

  const eventSource = ref<EventSource | null>(null)
  const reconnectTimer = ref<ReturnType<typeof setTimeout> | null>(null)
  const logs = ref<TaskLogView[]>([])
  const currentTextTimestamp = ref('')
  const logKeys = ref(new Set<string>())
  const connectionState = ref<TaskLogConnectionState>('connecting')
  const reconnectStatusText = ref('')
  let stopped = false

  function formatClock(date: Date | string = new Date()) {
    return formatClockInZone(date, timeZone)
  }

  function logEntryKey(entry: TaskLogView) {
    return entry.id ? `id:${entry.id}` : [entry.type, entry.timestamp, entry.category || '', entry.message].join('|')
  }

  function appendLog(entry: TaskLogView) {
    const key = logEntryKey(entry)
    if (logKeys.value.has(key)) return
    logKeys.value.add(key)
    logs.value.push(entry)
    const maxLogs = 2000
    if (logs.value.length > maxLogs) {
      const removed = logs.value.splice(0, logs.value.length - maxLogs)
      for (const old of removed) {
        logKeys.value.delete(logEntryKey(old))
      }
    }
  }

  function resetLogs(entries: TaskLogView[]) {
    logs.value = []
    logKeys.value = new Set()
    for (const entry of entries) appendLog(entry)
  }

  function closeEventSource() {
    if (eventSource.value) eventSource.value.close()
  }

  function stopTaskLogStream() {
    stopped = true
    closeEventSource()
    if (reconnectTimer.value) clearTimeout(reconnectTimer.value)
    reconnectTimer.value = null
  }

  function isTerminal() {
    return ['done', 'error', 'review', 'cancelled'].includes(String(task.value.step || ''))
  }

  async function syncTaskSnapshot() {
    try {
      const result: any = await $fetch(`/api/tasks/${taskId}`)
      const snapshot = result?.task
      if (!snapshot) return false
      task.value = {
        ...task.value,
        step: snapshot.status,
        progress: snapshot.progress || 0,
        stepProgress: snapshot.stepProgress || 0,
        stepMessage: snapshot.stepMessage || '',
        completedChunks: snapshot.completedChunks || 0,
        totalChunks: snapshot.totalChunks || 0,
        error: snapshot.error || null,
        sourceType: snapshot.sourceType || task.value.sourceType,
        sourceLanguage: snapshot.sourceLanguage || task.value.sourceLanguage,
        asrConfidence: snapshot.asrConfidence ?? task.value.asrConfidence,
        asrRunId: snapshot.asrRunId ?? task.value.asrRunId,
        createdAt: snapshot.createdAt || task.value.createdAt,
        updatedAt: snapshot.updatedAt || task.value.updatedAt,
        startedAt: snapshot.startedAt || task.value.startedAt,
        stepStartedAt: snapshot.stepStartedAt || task.value.stepStartedAt,
        finishedAt: snapshot.finishedAt || task.value.finishedAt,
        pausedAt: snapshot.pausedAt || task.value.pausedAt,
        pausedTotalMs: Number(snapshot.pausedTotalMs ?? task.value.pausedTotalMs ?? 0),
        queuedAt: snapshot.queuedAt || task.value.queuedAt,
        waitTotalMs: Number(snapshot.waitTotalMs ?? task.value.waitTotalMs ?? 0),
        activeTotalMs: Number(snapshot.activeTotalMs ?? task.value.activeTotalMs ?? 0),
        retryWaitTotalMs: Number(snapshot.retryWaitTotalMs ?? task.value.retryWaitTotalMs ?? 0),
        attemptStartedAt: snapshot.attemptStartedAt || task.value.attemptStartedAt,
        sortOrder: snapshot.sortOrder ?? task.value.sortOrder ?? null,
        pauseRequested: Boolean(snapshot.pauseRequested ?? task.value.pauseRequested),
        pauseRequestedAt: snapshot.pauseRequestedAt || task.value.pauseRequestedAt,
        currentText: ['done', 'error', 'review', 'cancelled'].includes(String(snapshot.status)) ? null : task.value.currentText
      }
      return ['done', 'error', 'review', 'cancelled'].includes(String(snapshot.status))
    } catch {
      return false
    }
  }

  function startTaskLogStream() {
    stopped = false
    if (isTerminal()) {
      task.value.currentText = null
      connectionState.value = 'history-only'
      return
    }

    let reconnectAttempts = 0
    const MAX_RECONNECT_ATTEMPTS = 10
    const BASE_RECONNECT_DELAY = 1000
    let lastLoggedStep = task.value.step || null
    let isIntentionalClose = false

    async function connectSSE() {
      if (stopped) return
      connectionState.value = reconnectAttempts > 0 ? 'reconnecting' : 'connecting'
      try {
        const terminal = await syncTaskSnapshot()
        if (stopped) return
        if (terminal) {
          connectionState.value = 'history-only'
          return
        }
      } catch { /* use stream fallback */ }
      if (stopped) return
      const es = new EventSource(`/api/sse/progress?taskId=${taskId}`)
      eventSource.value = es

      const handleTerminalEvent = (raw: MessageEvent, terminalStep: 'done' | 'error' | 'cancelled') => {
        reconnectAttempts = 0
        reconnectStatusText.value = ''
        connectionState.value = 'history-only'
        const data = JSON.parse(raw.data)
        task.value = { ...task.value, ...data, step: terminalStep, currentText: null }
        isIntentionalClose = true
        if (reconnectTimer.value) {
          clearTimeout(reconnectTimer.value)
          reconnectTimer.value = null
        }
        es.close()
      }

      es.addEventListener('progress', (e) => {
        reconnectAttempts = 0
        reconnectStatusText.value = ''
        connectionState.value = 'connected'
        const data = JSON.parse(e.data)
        task.value = { ...task.value, ...data }

        if (data.step === 'done' || data.step === 'error' || data.step === 'review' || data.step === 'cancelled') {
          isIntentionalClose = true
          if (reconnectTimer.value) {
            clearTimeout(reconnectTimer.value)
            reconnectTimer.value = null
          }
          es.close()
        }

        if (data.step && data.step !== lastLoggedStep) {
          lastLoggedStep = data.step
          void syncTaskSnapshot()
          if (!data.log) {
            const stepNames = {
              queued: '入队',
              probing: '分析媒体',
              extracting: '提取字幕',
              extracting_audio: '提取音频',
              transcribing: '语音识别',
              ocr: '图像字幕 OCR',
              parsing: '解析文本',
              translating: 'AI 翻译',
              exporting: '导出文件',
              review: '字幕核对',
              paused: '已暂停',
              done: '完成',
              cancelled: '已取消',
              error: '出错'
            }
            const currentStepName = (stepNames as Record<string, string>)[data.step] || data.step
            appendLog({
              type: data.step === 'error' || data.step === 'cancelled' ? 'error' : 'info',
              category: data.step === 'error' || data.step === 'cancelled' ? 'error' : 'system',
              message: data.step === 'error' ? '状态变更: 任务失败' : data.step === 'cancelled' ? '状态变更: 任务已取消' : `状态变更: ${currentStepName}`,
              timestamp: formatClock()
            })
          }
        }

        if (data.log) {
          appendLog({
            id: Number(data.logId) || undefined,
            type: data.step === 'error' || data.step === 'cancelled' || data.log.includes('!!!') ? 'error' : 'info',
            category: data.category || undefined,
            message: data.log,
            timestamp: formatClock()
          })
        }
      })

      es.addEventListener('done', (e) => handleTerminalEvent(e as MessageEvent, 'done'))
      es.addEventListener('task-error', (e) => handleTerminalEvent(e as MessageEvent, 'error'))
      es.addEventListener('cancelled', (e) => handleTerminalEvent(e as MessageEvent, 'cancelled'))

      es.onerror = () => {
        es.close()
        if (stopped || isIntentionalClose) return
        if (task.value.step === 'done' || task.value.step === 'error' || task.value.step === 'review' || task.value.step === 'cancelled') {
          connectionState.value = 'history-only'
          return
        }

        if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          const delay = Math.min(BASE_RECONNECT_DELAY * Math.pow(2, reconnectAttempts), 30000)
          reconnectAttempts++
          appendLog({ type: 'info', message: `连接中断，${delay / 1000}s 后自动重连 (${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})...`, timestamp: formatClock() })
          if (reconnectTimer.value) clearTimeout(reconnectTimer.value)
          reconnectTimer.value = setTimeout(connectSSE, delay)
        } else {
          connectionState.value = 'disconnected'
          reconnectStatusText.value = ''
        }
      }
    }

    void connectSSE()
  }

  return {
    logs,
    currentTextTimestamp,
    connectionState,
    reconnectStatusText,
    formatClock,
    appendLog,
    resetLogs,
    startTaskLogStream,
    stopTaskLogStream,
    closeEventSource
  }
}
