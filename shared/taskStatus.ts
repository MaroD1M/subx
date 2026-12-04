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
