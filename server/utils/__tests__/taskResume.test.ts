import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  tasks: new Map<string, any>(),
  jobs: new Map<string, any>(),
  snapshot: null as null | { tasks: Map<string, any>, jobs: Map<string, any> },
  enqueue: null as null | ((taskId: string) => boolean)
}))

const mockDb = {
  prepare(sql: string) {
    return {
      get(...args: any[]) {
        const taskId = String(args[0] || '')
        if (sql.includes('SELECT batch_id, priority, scheduled_at, retry_policy_json')) return state.jobs.get(taskId)
        if (sql.includes('SELECT status FROM tasks')) {
          const task = state.tasks.get(taskId)
          return task ? { status: task.status } : undefined
        }
        return undefined
      },
      run(...args: any[]) {
        const taskId = String(args[args.length - 1] || args[0] || '')
        if (sql.includes('UPDATE tasks SET pause_requested_at = NULL')) {
          const task = state.tasks.get(taskId)
          if (task) {
            task.pauseRequestedAt = null
            task.updatedAt = 'now'
          }
          return { changes: task ? 1 : 0 }
        }
        return { changes: 0 }
      }
    }
  },
  exec(sql: string) {
    if (/^\s*BEGIN/i.test(sql)) {
      state.snapshot = {
        tasks: new Map(Array.from(state.tasks, ([key, value]) => [key, { ...value }])),
        jobs: new Map(Array.from(state.jobs, ([key, value]) => [key, { ...value }]))
      }
    } else if (/^\s*ROLLBACK/i.test(sql)) {
      if (state.snapshot) {
        state.tasks = state.snapshot.tasks
        state.jobs = state.snapshot.jobs
      }
      state.snapshot = null
    } else if (/^\s*COMMIT/i.test(sql)) {
      state.snapshot = null
    }
  }
}

vi.mock('../db', () => ({ useDb: () => mockDb }))
vi.mock('../config', () => ({ ConfigService: { getConfig: vi.fn(async () => ({ apiKey: 'key', apiBaseUrl: 'http://localhost' })) } }))
vi.mock('../apiError', () => ({ apiError: (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode }) }))
vi.mock('../task', () => {
  const TaskService = {
    getTask: vi.fn((taskId: string) => {
      const task = state.tasks.get(taskId)
      if (!task) throw Object.assign(new Error('任务不存在'), { statusCode: 404 })
      return { ...task, pauseRequested: task.pauseRequestedAt != null }
    }),
    updateStatus: vi.fn(async (taskId: string, status: string, progress: number, data: any = {}) => {
      const task = state.tasks.get(taskId)
      if (!task) return
      if (task.status !== 'paused') return
      task.status = status
      task.progress = progress
      task.stepMessage = data.stepMessage
      task.pauseRequestedAt = null
    })
  }
  const globalTaskQueue = {
    isActive: vi.fn(() => false),
    enqueueOnly: vi.fn((taskId: string) => state.enqueue ? state.enqueue(taskId) : true),
    wake: vi.fn(async () => undefined)
  }
  return { TaskService, globalTaskQueue }
})
vi.mock('../taskRetry', () => ({ normalizeTaskRetryPolicy: (value: any) => value || { maxAttempts: 3 } }))

type ResumeHandler = (event: any) => Promise<any>
let resumeHandler: ResumeHandler

beforeEach(async () => {
  state.tasks.clear()
  state.jobs.clear()
  state.snapshot = null
  state.enqueue = null
  vi.resetModules()
  ;(globalThis as any).defineEventHandler = (handler: ResumeHandler) => handler
  ;(globalThis as any).getRouterParam = () => 'resume-task'
  resumeHandler = (await import('../../api/tasks/[id]/resume.post')).default as ResumeHandler
})

describe('task resume', () => {
  it('enqueues before changing the task status', async () => {
    state.tasks.set('resume-task', { taskId: 'resume-task', status: 'paused', progress: 40, stepProgress: 20, pauseRequestedAt: '2026-01-01 00:00:00' })
    state.jobs.set('resume-task', { batch_id: null, priority: 5, scheduled_at: null, retry_policy_json: '{}' })
    let statusWhenEnqueued = ''
    state.enqueue = (taskId) => {
      statusWhenEnqueued = state.tasks.get(taskId)?.status || ''
      return true
    }

    const result = await resumeHandler({})

    expect(result).toEqual({ success: true, status: 'queued' })
    expect(statusWhenEnqueued).toBe('paused')
    expect(state.tasks.get('resume-task')).toMatchObject({ status: 'queued', progress: 40, pauseRequestedAt: null })
  })

  it('rolls the task back to paused when enqueueing fails', async () => {
    state.tasks.set('resume-task', { taskId: 'resume-task', status: 'paused', progress: 40, stepProgress: 20, pauseRequestedAt: '2026-01-01 00:00:00' })
    state.jobs.set('resume-task', { batch_id: null, priority: 5, scheduled_at: null, retry_policy_json: '{}' })
    state.enqueue = () => { throw new Error('enqueue failed') }

    await expect(resumeHandler({})).rejects.toThrow('enqueue failed')

    expect(state.tasks.get('resume-task')).toMatchObject({
      status: 'paused',
      progress: 40,
      pauseRequestedAt: '2026-01-01 00:00:00'
    })
  })
})
