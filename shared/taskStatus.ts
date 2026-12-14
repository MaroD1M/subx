export const PROCESSING_TASK_STATUSES = [
  'probing',
  'extracting',
  'extracting_audio',
  'transcribing',
  'ocr',
  'parsing',
  'translating',
  'exporting'
] as const

export const ACTIVE_TASK_STATUSES = [
  'queued',
  'retrying',
  ...PROCESSING_TASK_STATUSES
] as const

export const TERMINAL_TASK_STATUSES = [
  'done',
  'review',
  'error',
  'cancelled'
] as const

function isTaskStatusIn(statuses: readonly string[], status: unknown): boolean {
  return statuses.includes(String(status || ''))
}

export function isProcessingTaskStatus(status: unknown): boolean {
  return isTaskStatusIn(PROCESSING_TASK_STATUSES, status)
}

export function isActiveTaskStatus(status: unknown): boolean {
  return isTaskStatusIn(ACTIVE_TASK_STATUSES, status)
}

export function isTerminalTaskStatus(status: unknown): boolean {
  return isTaskStatusIn(TERMINAL_TASK_STATUSES, status)
}

export const TASK_STATUS_LABELS: Record<string, string> = {
  queued: '排队中',
  pending: '等待中',
  received: '已接收',
  probing: '分析媒体',
  extracting: '提取字幕',
  extracting_audio: '提取音频',
  transcribing: '语音识别',
  paused: '已暂停',
  ocr: '图像字幕 OCR',
  parsing: '解析分块',
  translating: '翻译中',
  retrying: '自动重试',
  exporting: '导出中',
  processing: '处理中',
  running: '运行中',
  review: '待核对',
  done: '已完成',
  error: '失败',
  failed: '失败',
  cancelled: '已取消',
  skipped: '已跳过',
  ignored: '已忽略',
  sent: '已发送'
}

export const TASK_STATUS_PILL_CLASS: Record<string, string> = {
  queued: 'app-pill-neutral',
  pending: 'app-pill-neutral',
  received: 'app-pill-info',
  probing: 'app-pill-info',
  extracting: 'app-pill-info',
  extracting_audio: 'app-pill-info',
  transcribing: 'app-pill-info',
  paused: 'app-pill-warning',
  ocr: 'app-pill-info',
  parsing: 'app-pill-info',
  translating: 'app-pill-primary',
  retrying: 'app-pill-warning',
  exporting: 'app-pill-primary',
  processing: 'app-pill-primary',
  running: 'app-pill-primary',
  review: 'app-pill-warning',
  done: 'app-pill-success',
  error: 'app-pill-error',
  failed: 'app-pill-error',
  cancelled: 'app-pill-neutral',
  skipped: 'app-pill-neutral',
  ignored: 'app-pill-neutral',
  sent: 'app-pill-success'
}

export const TASK_PROGRESS_LABELS: Record<string, string> = {
  queued: '队列中',
  retrying: '等待自动重试',
  probing: '正在分析媒体',
  extracting: '正在提取字幕',
  extracting_audio: '正在提取音频',
  transcribing: '正在语音识别',
  ocr: '正在 OCR 识别图像字幕',
  parsing: '正在解析文本分块',
  translating: 'AI 翻译进行中',
  exporting: '正在生成输出文件',
  paused: '任务已暂停',
  cancelled: '任务已取消',
  done: '任务圆满完成',
  error: '任务失败'
}

export const BATCH_STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  scheduled: '已计划',
  queued: '排队中',
  running: '运行中',
  paused: '已暂停',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消'
}

export const BATCH_STATUS_PILL_CLASS: Record<string, string> = {
  draft: 'app-pill-neutral',
  scheduled: 'app-pill-warning',
  queued: 'app-pill-neutral',
  running: 'app-pill-primary',
  paused: 'app-pill-warning',
  completed: 'app-pill-success',
  failed: 'app-pill-danger',
  cancelled: 'app-pill-danger'
}

export const WATCH_EVENT_STATUS_LABELS: Record<string, string> = {
  pending: '待处理',
  queued: '已排队',
  processing: '处理中',
  done: '完成',
  failed: '失败',
  skipped: '已跳过',
  ignored: '已忽略'
}

export const WATCH_EVENT_STATUS_PILL_CLASS: Record<string, string> = {
  pending: 'app-pill-warning',
  queued: 'app-pill-warning',
  processing: 'app-pill-warning',
  done: 'app-pill-success',
  failed: 'app-pill-error',
  skipped: 'app-pill-neutral',
  ignored: 'app-pill-neutral'
}

export function taskStatusLabel(status: unknown, fallback = ''): string {
  const key = String(status || '')
  return TASK_STATUS_LABELS[key] || key || fallback
}

export function taskStatusPillClass(status: unknown): string {
  return TASK_STATUS_PILL_CLASS[String(status || '')] || 'app-pill-neutral'
}

export function batchStatusLabel(status: unknown): string {
  const key = String(status || '')
  return BATCH_STATUS_LABELS[key] || key || '-'
}

export function batchStatusPillClass(status: unknown): string {
  return BATCH_STATUS_PILL_CLASS[String(status || '')] || 'app-pill-neutral'
}

export function watchEventStatusLabel(status: unknown): string {
  const key = String(status || '')
  return WATCH_EVENT_STATUS_LABELS[key] || key || '-'
}

export function watchEventStatusPillClass(status: unknown): string {
  return WATCH_EVENT_STATUS_PILL_CLASS[String(status || '')] || 'app-pill-neutral'
}
