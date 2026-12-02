import { apiError } from '../../../utils/apiError'
import { ConfigService } from '../../../utils/config'
import { useDb } from '../../../utils/db'
import { TaskService, globalTaskQueue } from '../../../utils/task'
import { normalizeTaskRetryPolicy } from '../../../utils/taskRetry'

export default defineEventHandler(async (event) => {
  const taskId = getRouterParam(event, 'id')
  if (!taskId) throw apiError(400, 'Task ID is required')
  const task = TaskService.getTask(taskId)
  if (task.status !== 'paused') {
    if (task.pauseRequested) {
      throw apiError(409, '当前识别分段仍在完成中，请稍后再继续')
    }
    throw apiError(409, '任务不在暂停状态')
  }
  if (globalTaskQueue.isActive(taskId)) {
    throw apiError(409, '当前识别分段仍在完成中，请稍后再继续')
  }
  const config = await ConfigService.getConfig()
  const db = useDb()
  const job = db.prepare('SELECT batch_id, priority, scheduled_at, retry_policy_json FROM task_jobs WHERE task_id = ?').get(taskId) as { batch_id?: string | null, priority?: number, scheduled_at?: string | null, retry_policy_json?: string } | undefined
  let retryPolicy: any = undefined
  try { retryPolicy = job?.retry_policy_json ? JSON.parse(String(job.retry_policy_json)) : undefined } catch { retryPolicy = undefined }

  db.exec('BEGIN')
  try {
    db.prepare("UPDATE tasks SET pause_requested_at = NULL, updated_at = datetime('now') WHERE task_id = ?").run(taskId)
    const enqueued = globalTaskQueue.enqueueOnly(taskId, { apiKey: config.apiKey, baseUrl: config.apiBaseUrl }, {
      batchId: job?.batch_id || null,
      priority: job?.priority,
      scheduledAt: job?.scheduled_at || null,
      retryPolicy: retryPolicy ? normalizeTaskRetryPolicy(retryPolicy) : undefined
    })
    if (!enqueued) {
      throw apiError(409, '任务当前无法重新入队，请刷新后重试')
    }
    const statusPromise = TaskService.updateStatus(taskId, 'queued', task.progress, {
      stepProgress: task.stepProgress,
      stepMessage: '正在恢复任务...',
      log: '任务已恢复，将复用已完成的识别分段。'
    })
    const row = db.prepare('SELECT status FROM tasks WHERE task_id = ?').get(taskId) as { status?: string } | undefined
    if (row?.status !== 'queued') {
      throw apiError(409, '任务状态已变更，请刷新后重试')
    }
    db.exec('COMMIT')
    await statusPromise
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
    throw error
  }
  void globalTaskQueue.wake()
  return { success: true, status: 'queued' }
})
