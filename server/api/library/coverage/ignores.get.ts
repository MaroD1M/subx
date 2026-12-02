import { apiError } from '../../../utils/apiError'
import { listCoverageIgnores } from '../../../utils/coverageIgnores'
import { getMediaRoot } from '../../../utils/mediaRoots'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const rootId = String(query.rootId || '').trim()
  if (!rootId) throw apiError(400, '缺少媒体库 ID')
  await getMediaRoot(rootId)

  const targetLanguage = String(query.targetLanguage || '').trim() || undefined
  if (targetLanguage && !/^[A-Za-z0-9*][A-Za-z0-9*_-]{0,34}$/.test(targetLanguage)) {
    throw apiError(400, '目标语言格式不合法')
  }
  return {
    rootId,
    targetLanguage: targetLanguage || null,
    items: listCoverageIgnores(rootId, targetLanguage)
  }
})
