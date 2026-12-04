import { apiError } from '../utils/apiError'
import { SubtitleService, safePath } from '../utils/subtitle'
import { mergePreviewEntries } from '../utils/subtitlePreview'
import { logger } from '../utils/logger'

export default defineEventHandler(async (event) => {
  const { path, rootId } = getQuery(event) as { path: string, rootId?: string }

  if (!path) {
    throw apiError(400, 'Path is required')
  }

  const fullPath = await safePath(path, rootId)

  try {
    const entries = mergePreviewEntries(await SubtitleService.parseSubtitle(fullPath))
    return {
      entries: entries.slice(0, 50),
      total: entries.length
    }
  } catch (e: any) {
    logger.error({ err: { message: e?.message || String(e) }, path, rootId }, 'failed to read subtitle content')
    throw apiError(e.statusCode || 500, `Failed to read subtitle content: ${e.message}`)
  }
})
