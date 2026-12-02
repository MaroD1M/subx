import { z } from 'zod'
import { apiError } from '../../../../utils/apiError'
import {
  listCoverageIgnores,
  removeCoverageIgnores,
  validateCoverageIgnorePath
} from '../../../../utils/coverageIgnores'
import { getMediaRoot } from '../../../../utils/mediaRoots'
import { parseBody } from '../../../../utils/validation'

const unignoreSchema = z.object({
  rootId: z.string().min(1).max(200),
  targetLanguage: z.string().max(35).regex(/^(?:\*|[A-Za-z0-9][A-Za-z0-9_-]*)$/).optional(),
  paths: z.array(z.string().min(1).max(4096)).max(500).optional(),
  all: z.boolean().optional()
})

export default defineEventHandler(async (event) => {
  const body = await parseBody(event, unignoreSchema)
  const rootId = String(body.rootId || '').trim()
  if (!rootId) throw apiError(400, '缺少媒体库 ID')
  if (!body.all && (!body.paths || !body.paths.length)) {
    throw apiError(400, '请指定要取消忽略的路径')
  }
  const root = await getMediaRoot(rootId)

  const paths = []
  for (const path of body.paths || []) {
    let normalized: string
    try {
      normalized = validateCoverageIgnorePath(root.path, path)
    } catch (error: any) {
      throw apiError(400, error?.message || '忽略路径不合法')
    }
    paths.push(normalized)
  }

  const removed = removeCoverageIgnores(rootId, {
    targetLanguage: body.targetLanguage,
    paths,
    all: body.all === true
  })
  return {
    success: true,
    removed,
    items: listCoverageIgnores(rootId)
  }
})
