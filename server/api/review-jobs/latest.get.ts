import { apiError } from '../../utils/apiError'
import { ReviewJobService } from '../../utils/reviewJobs'

export default defineEventHandler((event) => {
  const query = getQuery(event) as { taskId?: string, kind?: string, all?: string }
  const taskId = String(query.taskId || '').trim()
  if (!taskId) throw apiError(400, 'taskId is required')
  if (String(query.all || '') === '1') {
    const jobs = ReviewJobService.listForTask(taskId, null, 50)
    return { job: jobs[0] || null, jobs }
  }
  const kind = query.kind === undefined ? 'retranslate' : (String(query.kind || '').trim() || null)
  return { job: ReviewJobService.latestForTask(taskId, kind) }
})
