import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const dbState = new Map<string, { status: string, progress: number, error?: string | null, forceRetranslate?: number, stepProgress?: number, stepMessage?: string | null, pauseRequestedAt?: string | null }>()
const jobs = new Map<string, { status: string }>()
const emitted: Array<{ event: string, payload: any }> = []

const mockDb = {
  prepare(sql: string) {
    return {
      get(taskId: string) {
        if (sql.includes('SELECT status')) {
          const row = dbState.get(taskId)
          return row ? { status: row.status, step_progress: row.stepProgress ?? 0, step_message: row.stepMessage ?? null, pause_requested_at: row.pauseRequestedAt ?? null } : undefined
        }

        if (sql.includes('SELECT * FROM tasks')) {
          const row = dbState.get(taskId)
          if (!row) return undefined
          return {
            task_id: taskId,
            file_path: '/tmp/demo.srt',
            started_at: null,
            step_started_at: null,
            finished_at: null,
            paused_at: null,
            paused_total_ms: 0,
            root_id: 'root-1',
            source_type: 'external',
            track_index: 0,
            model: 'gpt-test',
            target_lang: 'zh-CN',
            output_mode: 'translated',
            style_preset: 'default',
            translation_mode: 'non_stream',
            subtitle_format: 'srt',
            subtitle_style_preset: 'bilingual_simple',
            subtitle_style_json: null,
            bilingual_layout: 'translated_first',
            force_retranslate: row.forceRetranslate ?? 0,
            total_chunks: 0,
            done_chunks: 0,
            created_at: '2025-01-01 00:00:00',
            updated_at: '2025-01-01 00:00:00',
            status: row.status,
            progress: row.progress,
            step_progress: row.stepProgress ?? 0,
            step_message: row.stepMessage ?? null,
            pause_requested_at: row.pauseRequestedAt ?? null,
            error: row.error ?? null
          }
        }

        return undefined
      },
      run(...args: any[]) {
        if (sql.includes('INSERT INTO tasks')) {
          const [taskId, filePath, rootId, sourceType, trackIndex, model, targetLang, outputMode, stylePreset, stylePrompt, sourceLang, _sourceSubtitlePath, asrRunId, asrConfidence, _asrCheckpointKey, _forceAsrRefresh, _origin, _watchEventId, contentTitle, contentBackground, customInstructions, translationMode, subtitleFormat, subtitleStylePreset, _subtitleStyleJson, bilingualLayout, forceRetranslate, status, progress] = args
          dbState.set(String(taskId), { status: String(status), progress: Number(progress), error: null, forceRetranslate: Number(forceRetranslate) })
          return { changes: 1 }
        }

        if (sql.includes('UPDATE tasks SET status = ?, progress = ?')) {
          const [status, progress, , stepProgress, stepMessage, error, _startedAt, _stepStartedAt, _finishedAt, _pausedAt, _pausedTotalMs, _activeTotalMs, _attemptStartedAt, clearPauseRequest, taskId, expectedStatus] = args
          const current = dbState.get(taskId) ?? { status: 'queued', progress: 0, error: null }
          if (expectedStatus !== undefined && current.status !== expectedStatus) return { changes: 0 }
          dbState.set(taskId, { ...current, status: String(status), progress: Number(progress), error: error == null ? null : String(error), stepProgress: Number(stepProgress), stepMessage: stepMessage == null ? null : String(stepMessage), pauseRequestedAt: Number(clearPauseRequest) === 1 ? null : current.pauseRequestedAt })
          return { changes: 1 }
        }

        if (sql.includes("UPDATE tasks SET status = 'cancelled'")) {
          const [error, taskId] = args
          const current = dbState.get(taskId) ?? { status: 'queued', progress: 0, error: null }
          dbState.set(taskId, { ...current, status: 'cancelled', error: String(error) })
          return { changes: 1 }
        }

        if (sql.includes('INSERT INTO task_jobs')) {
          jobs.set(String(args[0]), { status: 'queued' })
          return { changes: 1 }
        }

        if (sql.includes('UPDATE task_jobs')) {
          const taskId = String(args[args.length - 1])
          const job = jobs.get(taskId)
          if (!job) return { changes: 0 }
          job.status = 'cancelled'
          return { changes: 1 }
        }

        if (sql.includes('INSERT INTO task_logs')) {
          return { changes: 1 }
        }

        return { changes: 0 }
      },
      all() {
        return []
      }
    }
  }
}

vi.mock('../db', () => ({
  useDb: () => mockDb
}))

vi.mock('../config', () => ({
  ConfigService: {
    getConfig: vi.fn(async () => ({ concurrency: 3 })),
    cleanupLogsIfNeeded: vi.fn(async () => undefined)
  }
}))

vi.mock('../mediaRoots', () => ({
  getMediaRoot: vi.fn().mockResolvedValue({ path: '/tmp', name: 'Test Root' }),
  resolveMediaPath: vi.fn()
}))

vi.mock('../video', () => ({ VideoService: {} }))
vi.mock('../subtitle', () => ({ SubtitleService: {} }))
vi.mock('../translation', () => ({ TranslationService: {} }))
vi.mock('../taskError', () => ({ classifyTaskError: (message: string) => ({ summary: message }) }))
vi.mock('~~/shared/stylePresets', () => ({ STYLE_PRESETS: {} }))
vi.mock('~~/types', () => ({}))

let TaskService: typeof import('../task').TaskService
let globalTaskQueue: typeof import('../task').globalTaskQueue
let taskEvents: typeof import('../task').taskEvents

beforeEach(async () => {
  dbState.clear()
  jobs.clear()
  emitted.length = 0
  vi.resetModules()
  const taskModule = await import('../task')
  TaskService = taskModule.TaskService
  globalTaskQueue = taskModule.globalTaskQueue
  taskEvents = taskModule.taskEvents
  taskEvents.removeAllListeners()
  taskEvents.on('progress', (payload) => emitted.push({ event: 'progress', payload }))
  taskEvents.on('done', (payload) => emitted.push({ event: 'done', payload }))
  taskEvents.on('error', (payload) => emitted.push({ event: 'error', payload }))
  taskEvents.on('cancelled', (payload) => emitted.push({ event: 'cancelled', payload }))
})

afterEach(() => {
  taskEvents?.removeAllListeners?.()
  vi.restoreAllMocks()
})

describe('Task cancellation guards', () => {
  it('records task start and stage timing on status transitions', async () => {
    dbState.set('task-timing', { status: 'queued', progress: 0, error: null })

    await TaskService.updateStatus('task-timing', 'probing', 5, {
      stepMessage: '正在分析媒体'
    })

    const progress = emitted.find(entry => entry.event === 'progress' && entry.payload.taskId === 'task-timing')
    expect(progress?.payload.startedAt).toBeTruthy()
    expect(progress?.payload.stepStartedAt).toBeTruthy()
    expect(progress?.payload.finishedAt).toBeNull()
  })

  it('does not overwrite cancelled tasks with later progress updates', async () => {
    dbState.set('task-cancelled', { status: 'cancelled', progress: 42, error: '用户取消任务' })

    await TaskService.updateStatus('task-cancelled', 'translating', 65, {
      log: '这条更新应被丢弃'
    })

    expect(dbState.get('task-cancelled')).toEqual({
      status: 'cancelled',
      progress: 42,
      error: '用户取消任务'
    })
    expect(emitted).toHaveLength(0)
  })

  it('detects persisted cancellation from another worker', async () => {
    dbState.set('task-remote-cancel', { status: 'cancelled', progress: 10, error: '用户取消任务' })
    const { ensureTaskNotCancelled, TaskCancelledError } = await import('../taskState')

    await expect(ensureTaskNotCancelled('task-remote-cancel')).rejects.toBeInstanceOf(TaskCancelledError)
  })

  it('detects a paused task from persisted status', async () => {
    dbState.set('task-paused', { status: 'paused', progress: 10, error: null })
    const { ensureTaskNotPaused, TaskPausedError } = await import('../taskState')

    await expect(ensureTaskNotPaused('task-paused')).rejects.toBeInstanceOf(TaskPausedError)
  })

  it('detects a pause request while the running segment finishes', async () => {
    dbState.set('task-pause-requested', { status: 'transcribing', progress: 20, error: null, pauseRequestedAt: '2025-01-01 00:00:05' })
    const { ensureTaskNotPaused, TaskPausedError } = await import('../taskState')

    await expect(ensureTaskNotPaused('task-pause-requested')).rejects.toBeInstanceOf(TaskPausedError)
  })

  it('maps pause_requested_at on task detail', () => {
    dbState.set('task-pause-mapped', { status: 'transcribing', progress: 20, error: null, pauseRequestedAt: '2025-01-01 00:00:05' })

    const task = TaskService.getTask('task-pause-mapped')
    expect(task.pauseRequested).toBe(true)
    expect(task.pauseRequestedAt).toBeTruthy()
  })

  it('does not map pauseRequested when no pause was requested', () => {
    dbState.set('task-pause-none', { status: 'transcribing', progress: 20, error: null })

    const task = TaskService.getTask('task-pause-none')
    expect(task.pauseRequested).toBe(false)
    expect(task.pauseRequestedAt).toBeUndefined()
  })

  it('emits cancelled as a terminal event', async () => {
    dbState.set('task-terminal', { status: 'queued', progress: 10, error: null })

    await TaskService.updateStatus('task-terminal', 'cancelled', 10, {
      log: '任务已被用户手动取消',
      level: 'warn'
    })

    expect(dbState.get('task-terminal')?.status).toBe('cancelled')
    expect(emitted.some(entry => entry.event === 'cancelled')).toBe(true)
    expect(emitted.at(-1)?.payload?.step).toBe('cancelled')
  })


  it('clears a pending pause request when the task reaches a terminal status', async () => {
    dbState.set('task-pause-terminal', { status: 'transcribing', progress: 20, error: null, pauseRequestedAt: '2025-01-01 00:00:05' })

    await TaskService.updateStatus('task-pause-terminal', 'done', 100, { stepMessage: '任务完成' })

    expect(dbState.get('task-pause-terminal')?.status).toBe('done')
    expect(dbState.get('task-pause-terminal')?.pauseRequestedAt).toBeNull()
  })

  it('persists forceRetranslate for retried tasks', async () => {
    await TaskService.createTask({
      taskId: 'task-force-retranslate',
      filePath: '/tmp/demo.srt',
      rootId: 'root-1',
      sourceType: 'external',
      trackIndex: 0,
      model: 'gpt-test',
      targetLanguage: 'zh-CN',
      outputMode: 'translated',
      stylePreset: 'default',
      translationMode: 'non_stream',
      subtitleFormat: 'srt',
      subtitleStylePreset: 'bilingual_simple',
      bilingualLayout: 'translated_first',
      forceRetranslate: true
    })

    const task = TaskService.getTask('task-force-retranslate')
    expect(task.forceRetranslate).toBe(true)
    expect(dbState.get('task-force-retranslate')?.forceRetranslate).toBe(1)
  })



  it('keeps review as terminal-like status for later progress updates', async () => {
    dbState.set('task-review', { status: 'review', progress: 96, error: '待字幕核对' })

    await TaskService.updateStatus('task-review', 'translating', 97, {
      log: '这条进度更新应被丢弃'
    })

    expect(dbState.get('task-review')).toEqual({
      status: 'review',
      progress: 96,
      error: '待字幕核对'
    })
  })

  it('allows review export to complete the task', async () => {
    dbState.set('task-review-export', { status: 'review', progress: 96, error: null })

    await TaskService.updateStatus('task-review-export', 'done', 100, {
      error: null,
      stepMessage: '核对导出完成'
    })

    expect(dbState.get('task-review-export')?.status).toBe('done')
    expect(emitted.some(entry => entry.event === 'done')).toBe(true)
  })

  it('skips queued tasks that were cancelled before execution starts', async () => {
    dbState.set('task-queued-cancelled', { status: 'queued', progress: 0, error: null })

    const processSpy = vi.spyOn(TaskService, 'process').mockResolvedValue(undefined)

    const promise = globalTaskQueue.add('task-queued-cancelled', { apiKey: 'k' })
    const removed = globalTaskQueue.cancel('task-queued-cancelled')
    await promise

    expect(removed).toBe(true)
    expect(processSpy).not.toHaveBeenCalled()
  })
})
