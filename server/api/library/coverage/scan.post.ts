import { apiError } from '../../../utils/apiError'
import { requireScope } from '../../../utils/apiTokens'
import {
  isValidCoverageLanguage,
  normalizeCoverageTargetLanguage,
  scanLibraryCoverage
} from '../../../utils/libraryCoverage'
import { getMediaRoot } from '../../../utils/mediaRoots'

export default defineEventHandler(async (event) => {
  requireScope(event, 'tasks:write')
  const body = await readBody(event)
  const rootId = String(body?.rootId || '').trim()
  if (!rootId) throw apiError(400, '缺少媒体库 ID')
  await getMediaRoot(rootId)

  const requestedLanguage = String(body?.targetLanguage || '').trim()
  if (!isValidCoverageLanguage(requestedLanguage)) {
    throw apiError(400, '目标语言格式不合法')
  }
  const targetLanguage = requestedLanguage ? normalizeCoverageTargetLanguage(requestedLanguage) : undefined
  const includeEmbedded = body?.includeEmbedded !== false

  return scanLibraryCoverage(rootId, { targetLanguage, includeEmbedded, refresh: true })
})
