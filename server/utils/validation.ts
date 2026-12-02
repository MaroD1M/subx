import { z } from 'zod'
import type { H3Event } from 'h3'

const outputModeSchema = z.enum(['translated', 'bilingual', 'original'])
const sourceTypeSchema = z.enum(['auto', 'embedded', 'external', 'asr', 'ocr'])
const subtitleFormatSchema = z.enum(['srt', 'ass', 'vtt', 'ttml', 'both'])
const singleSubtitleFormatSchema = z.enum(['srt', 'ass', 'vtt', 'ttml'])
export const languageTagSchema = z.string().min(1).max(35).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, '目标语言格式不合法')
const bilingualLayoutSchema = z.enum(['translated_first', 'original_first'])

const subtitleTypographySchema = z.object({
  fontFamily: z.string().max(80).optional(),
  fontSize: z.coerce.number().min(12).max(120).optional(),
  primaryColor: z.string().max(20).optional(),
  outlineColor: z.string().max(20).optional(),
  outlineWidth: z.coerce.number().min(0).max(10).optional(),
  shadow: z.coerce.number().min(0).max(10).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  marginV: z.coerce.number().min(0).max(300).optional(),
  alignment: z.enum(['bottom', 'top']).optional()
}).passthrough()

const subtitleStyleSchema = z.object({
  presetId: z.string().max(80).optional(),
  original: subtitleTypographySchema.optional(),
  translated: subtitleTypographySchema.optional(),
  lineGap: z.coerce.number().min(0).max(120).optional(),
  background: z.object({
    enabled: z.boolean().optional(),
    color: z.string().max(20).optional(),
    opacity: z.coerce.number().min(0).max(100).optional(),
    padding: z.coerce.number().min(0).max(30).optional()
  }).passthrough().optional()
}).passthrough()

const trackPolicyFieldsSchema = z.object({
  subtitleLanguage: z.string().max(20).optional(),
  audioLanguage: z.string().max(20).optional(),
  subtitleTrackIndex: z.coerce.number().int().min(0).optional(),
  audioTrackIndex: z.coerce.number().int().min(0).optional(),
  preferDefault: z.boolean().optional(),
  allowForcedSubtitle: z.boolean().optional(),
  fallbackToAsr: z.boolean().optional()
}).passthrough()

const trackPolicySchema = trackPolicyFieldsSchema.optional()

const batchFileEntrySchema = z.object({
  path: z.string().min(1),
  rootId: z.string().optional(),
  sourceType: sourceTypeSchema.optional(),
  trackIndex: z.coerce.number().int().min(0).optional(),
  trackPolicy: trackPolicyFieldsSchema.optional(),
  targetLanguage: languageTagSchema.optional(),
  outputMode: outputModeSchema.optional(),
  stylePreset: z.string().optional(),
  stylePrompt: z.string().max(4000).optional(),
  subtitleFormat: subtitleFormatSchema.optional(),
  subtitleStylePreset: z.string().optional(),
  subtitleStyle: subtitleStyleSchema.optional(),
  bilingualLayout: bilingualLayoutSchema.optional()
}).passthrough()

export const taskCreateSchema = z.object({
  filePath: z.string().optional(),
  rootId: z.string().optional(),
  sourceType: sourceTypeSchema.optional(),
  trackIndex: z.coerce.number().int().min(0).optional(),
  trackPolicy: trackPolicySchema,
  dedupeEpisodes: z.boolean().optional(),
  targetLanguage: languageTagSchema.optional(),
  outputMode: outputModeSchema.optional(),
  model: z.string().optional(),
  stylePreset: z.string().optional(),
  stylePrompt: z.string().max(4000).optional(),
  contentTitle: z.string().max(200).optional(),
  contentBackground: z.string().max(4000).optional(),
  customInstructions: z.string().max(4000).optional(),
  subtitleFormat: subtitleFormatSchema.optional(),
  subtitleStylePreset: z.string().optional(),
  subtitleStyle: subtitleStyleSchema.optional(),
  bilingualLayout: bilingualLayoutSchema.optional(),
  files: z.array(z.union([
    z.string(),
    batchFileEntrySchema
  ])).optional(),
  retryTaskId: z.string().optional(),
  forceAsrRefresh: z.boolean().optional(),
  batch: z.object({
    name: z.string().max(160).optional(),
    priority: z.coerce.number().int().min(-1000).max(1000).optional(),
    scheduledAt: z.string().optional(),
    retryPolicy: z.object({
      maxAttempts: z.coerce.number().int().min(1).max(10).optional(),
      backoff: z.enum(['fixed', 'exponential']).optional(),
      baseSeconds: z.coerce.number().int().min(5).max(3600).optional(),
      maxSeconds: z.coerce.number().int().min(5).max(86400).optional(),
      retryOn: z.array(z.string()).optional()
    }).optional()
  }).optional()
}).passthrough()

const taskRetryPolicySchema = z.object({
  maxAttempts: z.coerce.number().int().min(1).max(10).optional(),
  backoff: z.enum(['fixed', 'exponential']).optional(),
  baseSeconds: z.coerce.number().int().min(5).max(3600).optional(),
  maxSeconds: z.coerce.number().int().min(5).max(86400).optional(),
  retryOn: z.array(z.string()).optional()
}).passthrough()

export const taskBatchUpdateSchema = z.object({
  name: z.string().max(160).optional(),
  priority: z.coerce.number().int().min(-1000).max(1000).optional(),
  scheduledAt: z.string().nullable().optional(),
  retryPolicy: taskRetryPolicySchema.optional()
}).passthrough()

export const configUpdateSchema = z.record(z.string(), z.unknown())

const reviewTimeSchema = z.string()
  .regex(/^\d{1,3}:\d{2}:\d{2}[,.]\d{1,3}$/, '时间格式应为 HH:MM:SS,mmm')
  .refine((value) => {
    const match = value.match(/^\d{1,3}:(\d{2}):(\d{2})[,.]\d{1,3}$/)
    return Boolean(match && Number(match[1]) <= 59 && Number(match[2]) <= 59)
  }, '时间范围不合法')

export const reviewPatchSchema = z.object({
  entries: z.array(z.object({
    subtitleId: z.union([z.string(), z.number()]),
    translatedText: z.string().optional(),
    finalText: z.string().optional(),
    reviewStatus: z.string().optional(),
    startTime: reviewTimeSchema.optional(),
    endTime: reviewTimeSchema.optional(),
    sortOrder: z.number().optional(),
    selected: z.boolean().optional(),
    edited: z.boolean().optional()
  })).optional(),
  bilingualLayout: bilingualLayoutSchema.optional()
}).passthrough()

export const reviewExportSchema = z.object({
  subtitleFormat: singleSubtitleFormatSchema.optional(),
  outputMode: outputModeSchema.optional(),
  subtitleStylePreset: z.string().max(80).optional(),
  subtitleStyle: subtitleStyleSchema.optional(),
  bilingualLayout: bilingualLayoutSchema.optional()
}).passthrough()

export const reviewRetranslateSchema = z.object({
  subtitleIds: z.array(z.union([z.string(), z.number()])).min(1)
})

export const previewFrameSchema = z.object({
  taskId: z.string().max(80).optional(),
  filePath: z.string().max(4096).optional(),
  rootId: z.string().max(120).optional(),
  time: z.coerce.number().min(0).optional(),
  outputMode: outputModeSchema.optional(),
  subtitleStylePreset: z.string().max(80).optional(),
  subtitleStyle: subtitleStyleSchema.optional(),
  bilingualLayout: bilingualLayoutSchema.optional(),
  originalText: z.string().max(1000).optional(),
  translatedText: z.string().max(1000).optional()
}).passthrough()

export const taskPrioritySchema = z.object({
  priority: z.coerce.number().int().min(-1000).max(1000)
}).passthrough()

export const taskQueueReorderSchema = z.object({
  taskId: z.string().min(1),
  targetTaskId: z.string().min(1),
  position: z.enum(['before', 'after']).default('before')
})

export const reviewVersionCreateSchema = z.object({
  label: z.string().max(160).optional(),
  note: z.string().max(2000).optional()
}).passthrough()

export const reviewAbSchema = z.object({
  source: z.enum(['primary', 'fallback']).optional(),
  model: z.string().max(160).optional(),
  label: z.string().max(160).optional(),
  subtitleIds: z.array(z.union([z.string(), z.number()])).max(20000).optional()
}).passthrough()

export const proofreadRequestSchema = z.preprocess(value => value ?? {}, z.object({
  kind: z.enum(['glossary', 'consistency']).optional(),
  refresh: z.boolean().optional()
}).passthrough())

export const fileCreateSchema = z.object({
  name: z.string().min(1),
  parentPath: z.string().optional(),
  rootId: z.string().optional()
})

export const fileRenameSchema = z.object({
  path: z.string().min(1),
  newName: z.string().min(1),
  rootId: z.string().optional()
})

export const fileDeleteSchema = z.object({
  path: z.string().min(1),
  rootId: z.string().optional()
})

export const authPasskeySchema = z.object({
  passkey: z.string().min(1)
})

export const watchFolderCreateSchema = z.object({
  rootId: z.string().min(1),
  path: z.string().optional(),
  enabled: z.boolean().optional(),
  recursive: z.boolean().optional(),
  mode: z.enum(['new', 'backfill', 'both']).optional(),
  rules: z.record(z.string(), z.unknown()).optional(),
  outputPolicy: z.record(z.string(), z.unknown()).optional()
}).passthrough()

export const watchFolderUpdateSchema = z.object({
  rootId: z.string().min(1).optional(),
  path: z.string().optional(),
  enabled: z.boolean().optional(),
  recursive: z.boolean().optional(),
  mode: z.enum(['new', 'backfill', 'both']).optional(),
  rules: z.record(z.string(), z.unknown()).optional(),
  outputPolicy: z.record(z.string(), z.unknown()).optional()
}).passthrough()

export const watchBackfillSchema = z.object({
  start: z.string().optional(),
  end: z.string().optional(),
  path: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(5000).optional()
}).passthrough()

export const notificationChannelSchema = z.object({
  type: z.enum(['telegram', 'smtp', 'webhook', 'ntfy', 'discord', 'matrix', 'wecom']),
  name: z.string().min(1).max(120),
  config: z.record(z.string(), z.unknown()).default({}),
  enabled: z.boolean().optional()
})

const glossaryScopeSchema = z.enum(['global', 'series'])
const glossaryEntryFieldsSchema = z.object({
  source: z.string().min(1).max(200),
  target: z.string().min(1).max(2000),
  sourceLang: z.string().max(35).optional(),
  targetLang: z.string().max(35).optional(),
  scopeType: glossaryScopeSchema.optional(),
  scopeKey: z.string().max(500).optional(),
  category: z.string().max(80).optional(),
  notes: z.string().max(2000).optional(),
  priority: z.coerce.number().int().min(-1000).max(1000).optional(),
  enabled: z.boolean().optional(),
  locked: z.boolean().optional()
}).passthrough()

export const glossaryEntrySchema = glossaryEntryFieldsSchema
export const glossaryUpdateSchema = glossaryEntryFieldsSchema.partial().passthrough()
export const glossaryBulkSchema = z.object({
  entries: z.array(glossaryEntryFieldsSchema).min(1).max(5000),
  actor: z.string().max(120).optional()
}).passthrough()
export const glossaryImportSchema = z.object({
  content: z.string().min(1),
  format: z.enum(['csv', 'json']).optional(),
  scopeType: glossaryScopeSchema.optional(),
  scopeKey: z.string().max(500).optional(),
  strategy: z.enum(['skip', 'overwrite']).optional(),
  dryRun: z.boolean().optional(),
  filename: z.string().max(200).optional()
}).passthrough()
export const glossarySnapshotSchema = z.object({
  name: z.string().max(160).optional(),
  scopeType: glossaryScopeSchema.optional(),
  scopeKey: z.string().max(500).optional(),
  note: z.string().max(2000).optional()
}).passthrough()
export const glossaryRollbackSchema = z.object({
  snapshotId: z.coerce.number().int().positive()
}).passthrough()
export const glossaryListQuerySchema = z.object({
  scopeType: z.string().optional(),
  scopeKey: z.string().optional(),
  q: z.string().optional(),
  sourceLang: z.string().optional(),
  targetLang: z.string().optional(),
  enabled: z.preprocess(value => value === undefined || value === '' ? undefined : (value === true || value === 'true' || value === '1' ? true : (value === false || value === 'false' || value === '0' ? false : undefined)), z.boolean().optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(20)
}).passthrough()

export const apiTokenCreateSchema = z.object({
  name: z.string().min(1).max(80),
  scopes: z.array(z.string()).optional(),
  expiresInDays: z.coerce.number().int().min(1).max(3650).optional(),
  expiresAt: z.string().optional()
})

export const storageCleanupSchema = z.object({
  targets: z.array(z.enum(['asrAudio', 'aiLogs', 'taskTemp', 'taskLogs', 'ocrTemp', 'previewCache', 'translationCache'])).min(1),
  days: z.coerce.number().int().min(1).max(3650).optional(),
  all: z.boolean().optional()
})

export const taskListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  status: z.string().optional(),
  q: z.string().optional()
})

export async function parseBody<T extends z.ZodTypeAny>(event: H3Event, schema: T): Promise<z.infer<T>> {
  const body = await readBody(event)
  const result = schema.safeParse(body)
  if (!result.success) {
    const message = result.error.issues
      .map(issue => `${issue.path.join('.') || 'body'}: ${issue.message}`)
      .join('; ')
    throw createError({ statusCode: 400, message: `请求参数不合法: ${message}` })
  }
  return result.data as z.infer<T>
}
