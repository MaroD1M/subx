import { ConfigService } from '../utils/config'
import { globalTaskQueue, taskEvents } from '../utils/task'
import { WatchService } from '../utils/watchService'
import { NotificationService } from '../utils/notifications'
import { IntegrationService } from '../utils/integrations'
import { ReviewJobService } from '../utils/reviewJobs'
import { startAutoBackupScheduler } from '../utils/backup'
import { CoverageAutoFillService } from '../utils/coverageAutoFill'
import { updateCoverageIndexForTask } from '../utils/libraryCoverage'
import { TaskBatchService } from '../utils/taskBatches'
import { logger } from '../utils/logger'

let automationListenersRegistered = false
const RECOVERY_INTERVAL_MS = 5 * 60 * 1000
const globalState = globalThis as any

function registerAutomationListeners() {
  if (automationListenersRegistered) return
  automationListenersRegistered = true
  taskEvents.on('done', ({ taskId }: { taskId: string }) => {
    WatchService.finishTask(taskId, 'done')
    IntegrationService.finishTask(taskId, 'done')
    updateCoverageIndexForTask(taskId)
    const batch = TaskBatchService.refreshForTask(taskId)
    if (batch?.status === 'completed') void NotificationService.notifyBatchEvent(batch, 'batch_completed').catch(error => logger.warn({ err: { message: error?.message || String(error) }, batchId: batch?.id, event: 'batch_completed', taskId }, 'batch notification failed'))
    if (batch?.status === 'failed') void NotificationService.notifyBatchEvent(batch, 'batch_failed').catch(error => logger.warn({ err: { message: error?.message || String(error) }, batchId: batch?.id, event: 'batch_failed', taskId }, 'batch notification failed'))
    void NotificationService.notifyTaskEvent(taskId, 'task_done')
    void NotificationService.notifyTaskEvent(taskId, 'low_confidence')
  })
  taskEvents.on('review', ({ taskId }: { taskId: string }) => {
    WatchService.finishTask(taskId, 'review')
    updateCoverageIndexForTask(taskId)
    const batch = TaskBatchService.refreshForTask(taskId)
    if (batch?.status === 'completed') void NotificationService.notifyBatchEvent(batch, 'batch_completed').catch(error => logger.warn({ err: { message: error?.message || String(error) }, batchId: batch?.id, event: 'batch_completed', taskId }, 'batch notification failed'))
    if (batch?.status === 'failed') void NotificationService.notifyBatchEvent(batch, 'batch_failed').catch(error => logger.warn({ err: { message: error?.message || String(error) }, batchId: batch?.id, event: 'batch_failed', taskId }, 'batch notification failed'))
    void NotificationService.notifyTaskEvent(taskId, 'task_review_required').catch(error => logger.warn({ err: { message: error?.message || String(error) }, taskId, event: 'task_review_required' }, 'review notification failed'))
  })
  taskEvents.on('error', ({ taskId }: { taskId: string }) => {
    WatchService.finishTask(taskId, 'error')
    IntegrationService.finishTask(taskId, 'error')
    updateCoverageIndexForTask(taskId)
    const batch = TaskBatchService.refreshForTask(taskId)
    if (batch?.status === 'completed') void NotificationService.notifyBatchEvent(batch, 'batch_completed').catch(error => logger.warn({ err: { message: error?.message || String(error) }, batchId: batch?.id, event: 'batch_completed', taskId }, 'batch notification failed'))
    if (batch?.status === 'failed') void NotificationService.notifyBatchEvent(batch, 'batch_failed').catch(error => logger.warn({ err: { message: error?.message || String(error) }, batchId: batch?.id, event: 'batch_failed', taskId }, 'batch notification failed'))
    void NotificationService.notifyTaskEvent(taskId, 'task_error')
  })
  taskEvents.on('cancelled', ({ taskId }: { taskId: string }) => {
    WatchService.finishTask(taskId, 'cancelled')
    IntegrationService.finishTask(taskId, 'cancelled')
    updateCoverageIndexForTask(taskId)
    TaskBatchService.refreshForTask(taskId)
    void NotificationService.notifyTaskEvent(taskId, 'task_cancelled')
  })
}

async function recoverRuntimeState(startup = false) {
  try {
    await globalTaskQueue.recoverInterrupted({ startup })
  } catch (e) {
    logger.error({ err: { message: (e as any)?.message || String(e) } }, 'failed to recover interrupted tasks')
  }
  try {
    NotificationService.recoverStuck()
  } catch (e) {
    logger.error({ err: { message: (e as any)?.message || String(e) } }, 'failed to recover stuck notifications')
  }
}

export default defineNitroPlugin(async () => {
  await recoverRuntimeState(true)
  try {
    ReviewJobService.recoverInterrupted()
  } catch (e) {
    logger.error({ err: { message: (e as any)?.message || String(e) } }, 'failed to recover review jobs')
  }

  try {
    await ConfigService.cleanupLogs()
  } catch (e) {
    logger.error({ err: { message: (e as any)?.message || String(e) } }, 'failed to cleanup logs')
  }

  registerAutomationListeners()

  try {
    await WatchService.start()
  } catch (e) {
    logger.error({ err: { message: (e as any)?.message || String(e) } }, 'failed to start watch service')
  }

  if (!globalState.__subxRecoveryTimer) {
    globalState.__subxRecoveryTimer = setInterval(() => {
      void recoverRuntimeState()
    }, RECOVERY_INTERVAL_MS)
    globalState.__subxRecoveryTimer.unref?.()
  }

  try {
    startAutoBackupScheduler()
  } catch (e) {
    logger.error({ err: { message: (e as any)?.message || String(e) } }, 'failed to start auto backup scheduler')
  }

  try {
    CoverageAutoFillService.startScheduler()
  } catch (e) {
    logger.error({ err: { message: (e as any)?.message || String(e) } }, 'failed to start coverage auto-fill scheduler')
  }
})
