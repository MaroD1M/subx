import { isActiveTaskStatus, isTerminalTaskStatus } from './taskStatus'

export interface TaskViewStateLike {
  status?: unknown
  queueStatus?: unknown
  pauseRequested?: unknown
  sourceType?: unknown
}

export function isTerminalTask(task: TaskViewStateLike | null | undefined): boolean {
  return isTerminalTaskStatus(task?.status)
}

export function isCancelableTask(task: TaskViewStateLike | null | undefined): boolean {
  return !isTerminalTask(task)
}

export function canResumeTask(task: TaskViewStateLike | null | undefined): boolean {
  return String(task?.status || '') === 'paused' && !task?.pauseRequested
}

export function isActiveStatus(status: unknown): boolean {
  return isActiveTaskStatus(status)
}

export function canPauseQueue(task: TaskViewStateLike | null | undefined): boolean {
  const status = String(task?.status || '')
  if (task?.pauseRequested || ['paused', 'done', 'error', 'cancelled', 'review'].includes(status)) return false
  const queueStatus = String(task?.queueStatus || '')
  if (queueStatus === 'running') {
    return String(task?.sourceType || '') === 'asr'
      && !['parsing', 'translating', 'exporting'].includes(status)
  }
  return ['queued', 'retrying'].includes(queueStatus || status)
}

export function canChangeQueuePriority(task: TaskViewStateLike | null | undefined): boolean {
  const queueStatus = String(task?.queueStatus || '')
  if (queueStatus) return ['queued', 'paused'].includes(queueStatus)
  return ['queued', 'paused'].includes(String(task?.status || ''))
}

export function isPausePending(task: TaskViewStateLike | null | undefined): boolean {
  return Boolean(task?.pauseRequested) && task?.status !== 'paused'
}

export function statusBadgeStatus(task: TaskViewStateLike | null | undefined): unknown {
  return isPausePending(task) ? 'paused' : task?.status
}

export function statusBadgeLabel(task: TaskViewStateLike | null | undefined): string | undefined {
  return isPausePending(task) ? '暂停中' : undefined
}
