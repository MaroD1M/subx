import { apiError } from '../../utils/apiError'
import { requireScope } from '../../utils/apiTokens'
import { QueueReorderError, reorderWaitingTask } from '../../utils/taskQueue'
import { parseBody, taskQueueReorderSchema } from '../../utils/validation'
import { globalTaskQueue } from '../../utils/task'

export default defineEventHandler(async (event) => {
  requireScope(event, 'tasks:write')
  const body = await parseBody(event, taskQueueReorderSchema)
  try {
    reorderWaitingTask(body.taskId, body.targetTaskId, body.position)
  } catch (error) {
    if (error instanceof QueueReorderError) {
      throw apiError(error.statusCode, error.message)
    }
    throw error
  }
  void globalTaskQueue.wake()
  return { success: true }
})
