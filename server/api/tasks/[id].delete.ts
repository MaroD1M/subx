import { apiError } from '../../utils/apiError'
import { useDb } from '../../utils/db'
import { globalTaskQueue, removeTaskArtifacts } from '../../utils/task'
import { QueueControlService } from '../../utils/queueControl'
import { isActiveTaskStatus } from '~~/shared/taskStatus'
import { logger } from '../../utils/logger'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw apiError(400, 'Task ID is required')
  }

  if (globalTaskQueue.isActive(id) || globalTaskQueue.isQueued(id)) {
    throw apiError(409, '任务仍在运行或排队中，请先取消任务')
  }

  const db = useDb()

  try {
    const task = db.prepare('SELECT task_id, status, asr_checkpoint_key, batch_id FROM tasks WHERE task_id = ?').get(id) as any
    if (!task) {
      throw apiError(404, 'Task not found')
    }
    if (isActiveTaskStatus(task.status)) {
      throw apiError(409, '任务仍在运行或排队中，请先取消任务')
    }

    let deletedCount = 0
    db.exec('BEGIN')
    try {
      if (task.asr_checkpoint_key) {
        try { db.prepare('DELETE FROM asr_checkpoints WHERE checkpoint_key = ?').run(task.asr_checkpoint_key) } catch { /* old schema */ }
      }
      db.prepare('DELETE FROM task_jobs WHERE task_id = ?').run(id)
      db.prepare('DELETE FROM task_logs WHERE task_id = ?').run(id)
      db.prepare('DELETE FROM task_review_entries WHERE task_id = ?').run(id)
      try { db.prepare('DELETE FROM task_review_versions WHERE task_id = ?').run(id) } catch { /* old schema */ }
      try { db.prepare('DELETE FROM task_proofread_cache WHERE task_id = ?').run(id) } catch { /* old schema */ }
      try { db.prepare('DELETE FROM translation_quality_entries WHERE task_id = ?').run(id) } catch { /* old schema */ }
      try { db.prepare('DELETE FROM translation_quality_runs WHERE task_id = ?').run(id) } catch { /* old schema */ }
      try { db.prepare('DELETE FROM asr_segments WHERE run_id IN (SELECT id FROM transcription_runs WHERE task_id = ?)').run(id) } catch { /* old schema */ }
      try { db.prepare('DELETE FROM transcription_runs WHERE task_id = ?').run(id) } catch { /* old schema */ }
      try { db.prepare('DELETE FROM review_jobs WHERE task_id = ?').run(id) } catch { /* old schema */ }
      db.prepare('DELETE FROM task_responses WHERE task_id = ?').run(id)
      const info = db.prepare('DELETE FROM tasks WHERE task_id = ?').run(id)
      deletedCount = Number(info.changes || 0)
      if (task.batch_id) {
        db.prepare('DELETE FROM task_batches WHERE id = ? AND NOT EXISTS (SELECT 1 FROM tasks WHERE batch_id = ?)').run(task.batch_id, task.batch_id)
      }
      if (!db.prepare('SELECT 1 AS found FROM tasks LIMIT 1').get()) {
        QueueControlService.setPaused(false)
      }
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
      throw error
    }
    removeTaskArtifacts(id)

    return { success: true, deletedCount }
  } catch (error: any) {
    if (error?.statusCode) throw error
    logger.error({ err: { message: error?.message || String(error) }, taskId: id }, 'failed to delete task')
    throw apiError(500, 'Failed to delete task')
  }
})
