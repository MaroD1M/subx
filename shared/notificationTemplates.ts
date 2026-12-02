import { NOTIFICATION_EVENT_LABELS } from './notificationEvents'

const VARIABLE_PATTERN = /\{\{\s*([\w.]+)\s*\}\}/g

function getPath(context: Record<string, any>, path: string) {
  return path.split('.').reduce<any>((value, part) => {
    if (value == null) return undefined
    return value[part]
  }, context)
}

function stringifyValue(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function jsonPart(value: unknown) {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return JSON.stringify(String(value)).slice(1, -1)
}

export function renderNotificationTemplate(template: string, context: Record<string, any>, fallback = ''): string {
  const text = String(template || '')
  if (!text.trim()) return fallback
  return text.replace(VARIABLE_PATTERN, (_match, path: string) => stringifyValue(getPath(context, path)))
}

export function renderNotificationJsonTemplate(template: string, context: Record<string, any>): any {
  const text = String(template || '').trim()
  if (!text) return null
  const rendered = text.replace(VARIABLE_PATTERN, (_match, path: string) => jsonPart(getPath(context, path)))
  return JSON.parse(rendered)
}

export interface NotificationTemplateInsertion {
  text: string
  caret: number
}

export function insertNotificationTemplateToken(current: string, token: string, start?: number, end?: number): NotificationTemplateInsertion {
  const text = String(current || '')
  const from = Math.min(Math.max(0, Number.isFinite(start) ? Number(start) : text.length), text.length)
  const to = Math.min(Math.max(from, Number.isFinite(end) ? Number(end) : from), text.length)
  return {
    text: `${text.slice(0, from)}${token}${text.slice(to)}`,
    caret: from + token.length
  }
}

export const NOTIFICATION_COMMON_TEMPLATE_VARIABLE_KEYS = [
  'event',
  'eventLabel',
  'timestamp',
  'url',
  'task.fileName',
  'task.statusLabel',
  'task.progress',
  'task.error',
  'task.outputPath',
  'batch.name',
  'watch.folderName'
] as const

export interface NotificationTemplateExampleEvent {
  key: string
  label: string
  context: Record<string, any>
}

const EXAMPLE_TIMESTAMP = '2026-11-18T04:30:00.000Z'
const EXAMPLE_URL = 'https://subx.example.com'

function exampleEvent(
  key: string,
  context: Record<string, any>
): NotificationTemplateExampleEvent {
  return {
    key,
    label: NOTIFICATION_EVENT_LABELS[key] || key,
    context: {
      event: key,
      eventLabel: NOTIFICATION_EVENT_LABELS[key] || key,
      timestamp: EXAMPLE_TIMESTAMP,
      url: EXAMPLE_URL,
      task: null,
      batch: null,
      watch: null,
      glossary: null,
      ...context
    }
  }
}

const TASK_DONE_EXAMPLE = exampleEvent('task_done', {
  title: '✅ SubX 任务完成',
  body: [
    '📄 文件：Demo.Show.S01E01.mkv',
    '📌 状态：已完成',
    '🎯 输出：双语 · SRT · 译文在上',
    '📚 字幕来源：语音识别',
    '🌐 目标语言：简体中文',
    '🤖 模型：deepseek-chat',
    '📥 任务来源：自动监控',
    '⏱️ 耗时：3 分 12 秒',
    '💾 输出文件：Shows/Demo Show/Demo.Show.S01E01.zh-CN.srt'
  ].join('\n'),
  task: {
    id: 'f3a2c1d4e5',
    fileName: 'Demo.Show.S01E01.mkv',
    filePath: 'Shows/Demo Show/Demo.Show.S01E01.mkv',
    status: 'done',
    statusLabel: '已完成',
    progress: 100,
    model: 'deepseek-chat',
    targetLanguage: '简体中文',
    outputMode: '双语',
    sourceType: '语音识别',
    outputPath: 'Shows/Demo Show/Demo.Show.S01E01.zh-CN.srt',
    error: '',
    elapsed: '3 分 12 秒',
    origin: '自动监控'
  }
})

const TASK_ERROR_EXAMPLE = exampleEvent('task_error', {
  title: '❌ SubX 任务失败',
  body: [
    '📄 文件：Demo.Show.S01E02.mkv',
    '📌 状态：失败',
    '🎯 输出：双语 · SRT · 译文在上',
    '📚 字幕来源：语音识别',
    '🌐 目标语言：简体中文',
    '🤖 模型：deepseek-chat',
    '📥 任务来源：自动监控',
    '⏱️ 耗时：0 分 18 秒',
    '❗ 错误：鉴权失败：API Key 无效'
  ].join('\n'),
  task: {
    id: 'a1b2c3d4e5',
    fileName: 'Demo.Show.S01E02.mkv',
    filePath: 'Shows/Demo Show/Demo.Show.S01E02.mkv',
    status: 'failed',
    statusLabel: '失败',
    progress: 42,
    model: 'deepseek-chat',
    targetLanguage: '简体中文',
    outputMode: '双语',
    sourceType: '语音识别',
    outputPath: '',
    error: '鉴权失败：API Key 无效',
    elapsed: '0 分 18 秒',
    origin: '自动监控'
  }
})

const BATCH_COMPLETED_EXAMPLE = exampleEvent('batch_completed', {
  title: '🎉 批次完成',
  body: ['📦 批次：秋季新番', '📌 状态：批次完成', '📊 进度：12/12', '❗ 失败：0'].join('\n'),
  batch: {
    id: 'batch_9f8e7d6c',
    name: '秋季新番',
    status: 'completed',
    taskCount: 12,
    completedCount: 12,
    failedCount: 0
  }
})

const WATCH_ERROR_EXAMPLE = exampleEvent('watch_error', {
  title: '⚠️ SubX 监控目录异常',
  body: ['📁 目录：新番下载', '📍 路径：Anime/2026', '❗ 错误：目录不可访问：权限不足'].join('\n'),
  watch: {
    folderName: '新番下载',
    path: 'Anime/2026',
    error: '目录不可访问：权限不足'
  }
})

const GLOSSARY_IMPORTED_EXAMPLE = exampleEvent('glossary_imported', {
  title: '📖 SubX 术语库导入完成',
  body: ['📚 作用域：系列 demo-show', '📊 总计：120', '➕ 新增：30', '♻️ 更新：8', '⏭️ 跳过：82'].join('\n'),
  glossary: {
    scopeType: 'series',
    scopeKey: 'demo-show',
    total: 120,
    inserted: 30,
    updated: 8,
    skipped: 82
  }
})

const TEST_EXAMPLE = exampleEvent('test', {
  title: '🔔 SubX 测试通知',
  body: ['🔔 这是一条来自 SubX 的测试通知。', '🕒 时间：2026-11-18 12:30:00', '📡 渠道：示例渠道'].join('\n')
})

export const NOTIFICATION_TEMPLATE_EXAMPLE_EVENTS: NotificationTemplateExampleEvent[] = [
  TASK_DONE_EXAMPLE,
  TASK_ERROR_EXAMPLE,
  BATCH_COMPLETED_EXAMPLE,
  WATCH_ERROR_EXAMPLE,
  GLOSSARY_IMPORTED_EXAMPLE,
  TEST_EXAMPLE
]

export function getNotificationTemplateExampleEvent(key: string): NotificationTemplateExampleEvent {
  return NOTIFICATION_TEMPLATE_EXAMPLE_EVENTS.find(event => event.key === key) || TEST_EXAMPLE
}
