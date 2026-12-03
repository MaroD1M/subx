import { apiError } from '../../../utils/apiError'
import { requireScope } from '../../../utils/apiTokens'
import { ConfigService } from '../../../utils/config'
import { buildCoverageIndexView } from '../../../utils/coverageIndexView'
import { isValidCoverageLanguage, normalizeCoverageTargetLanguage } from '../../../utils/libraryCoverage'
import { getMediaRoot } from '../../../utils/mediaRoots'

export default defineEventHandler(async (event) => {
  requireScope(event, 'tasks:read')
  const query = getQuery(event) as { rootId?: string, targetLanguage?: string }
  const rootId = String(query.rootId || '').trim()
  if (!rootId) throw apiError(400, '缺少媒体库 ID')
  await getMediaRoot(rootId)

  const requestedLanguage = String(query.targetLanguage || '').trim()
  if (requestedLanguage && !isValidCoverageLanguage(requestedLanguage)) {
    throw apiError(400, '目标语言格式不合法')
  }
  const config = await ConfigService.getConfig()
  const targetLanguage = normalizeCoverageTargetLanguage(
    requestedLanguage,
    String(config.targetLanguage || 'zh-CN')
  ) || 'zh-CN'

  return buildCoverageIndexView(rootId, targetLanguage)
})
