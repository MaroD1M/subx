import { z } from 'zod'
import { apiError } from '../../../utils/apiError'
import {
  listCoverageIgnores,
  upsertCoverageIgnores,
  validateCoverageIgnorePath
} from '../../../utils/coverageIgnores'
import { getMediaRoot } from '../../../utils/mediaRoots'
import { parseBody } from '../../../utils/validation'

const ignoreFilesSchema = z.object({
  rootId: z.string().min(1).max(200),
  targetLanguage: z.string().max(35).regex(/^(?:\*|[A-Za-z0-9][A-Za-z0-9_-]*)$/).optional(),
  reason: z.string().max(500).optional(),
  files: z.array(z.object({
    path: z.string().min(1).max(4096),
    reason: z.string().max(500).optional()
  })).min(1).max(500)
})

export default defineEventHandler(async (event) => {
  const body = await parseBody(event, ignoreFilesSchema)
  const rootId = String(body.rootId || '').trim()
  if (!rootId) throw apiError(400, '缺少媒体库 ID')
  const root = await getMediaRoot(rootId)

  const files = []
  for (const file of body.files) {
    let normalized: string
    try {
      normalized = validateCoverageIgnorePath(root.path, file.path)
    } catch (error: any) {
      throw apiError(400, error?.message || '忽略路径不合法')
    }
    files.push({ path: normalized, reason: file.reason })
  }

  const count = upsertCoverageIgnores(rootId, body.targetLanguage, files, { reason: body.reason })
  return {
    success: true,
    count,
    items: listCoverageIgnores(rootId)
  }
})
