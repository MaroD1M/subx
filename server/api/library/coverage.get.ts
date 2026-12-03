import { apiError } from '../../utils/apiError'
import { requireScope } from '../../utils/apiTokens'
import { ConfigService } from '../../utils/config'
import {
  getCachedLibraryCoverage,
  getCoveragePersistenceWarnings,
  isValidCoverageLanguage,
  normalizeCoverageTargetLanguage,
  scanLibraryCoverage
} from '../../utils/libraryCoverage'
import { getMediaRoot } from '../../utils/mediaRoots'

export default defineEventHandler(async (event) => {
  const query = getQuery(event) as {
    rootId?: string
    targetLanguage?: string
    refresh?: string | string[]
    includeEmbedded?: string | string[]
  }
  const rootId = String(query.rootId || '').trim()
  if (!rootId) throw apiError(400, '缺少媒体库 ID')

  const requestedLanguage = String(query.targetLanguage || '').trim()
  if (!isValidCoverageLanguage(requestedLanguage)) {
    throw apiError(400, '目标语言格式不合法')
  }
  const targetLanguage = requestedLanguage ? normalizeCoverageTargetLanguage(requestedLanguage) : undefined
  const refreshValue = Array.isArray(query.refresh) ? query.refresh[0] : query.refresh
  const refresh = refreshValue === '1' || String(refreshValue || '').toLowerCase() === 'true'
  const includeEmbeddedValue = Array.isArray(query.includeEmbedded)
    ? query.includeEmbedded[0]
    : query.includeEmbedded
  const includeEmbedded = !(
    includeEmbeddedValue === '0'
    || String(includeEmbeddedValue || '').toLowerCase() === 'false'
  )

  if (refresh) {
    requireScope(event, 'tasks:write')
    return scanLibraryCoverage(rootId, { targetLanguage, refresh: true, includeEmbedded })
  }

  requireScope(event, 'tasks:read')
  const cached = await getCachedLibraryCoverage(rootId, { targetLanguage, includeEmbedded })
  if (cached) return cached

  const resolvedLanguage = normalizeCoverageTargetLanguage(
    targetLanguage,
    String((await ConfigService.getConfig()).targetLanguage || 'zh-CN').trim()
  ) || 'zh-CN'
  let rootName = '默认媒体库'
  try {
    rootName = (await getMediaRoot(rootId)).name
  } catch { /* keep fallback name */ }

  return {
    rootId,
    rootName,
    targetLanguage: resolvedLanguage,
    includeEmbedded,
    scanned: 0,
    truncated: false,
    cachedAt: null,
    hasCache: false,
    warnings: getCoveragePersistenceWarnings(rootId, resolvedLanguage),
    summary: { total: 0, done: 0, audio: 0, review: 0, processing: 0, failed: 0, missing: 0, ignored: 0 },
    series: [],
    files: []
  }
})
