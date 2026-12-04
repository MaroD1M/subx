import { describe, expect, it } from 'vitest'
import {
  canChangeQueuePriority,
  canPauseQueue,
  canResumeTask,
  isActiveStatus,
  isCancelableTask,
  isPausePending,
  isTerminalTask,
  statusBadgeLabel,
  statusBadgeStatus
} from '../../shared/taskViewState'

const activeStatuses = [
  'queued',
  'retrying',
  'probing',
  'extracting',
  'extracting_audio',
  'transcribing',
  'ocr',
  'parsing',
  'translating',
  'exporting'
]

const terminalStatuses = ['done', 'review', 'error', 'cancelled']

describe('shared task view state', () => {
  describe('active and terminal predicates', () => {
    it('treats every active status as active', () => {
      for (const status of activeStatuses) expect(isActiveStatus(status)).toBe(true)
      expect(isActiveStatus('paused')).toBe(false)
      for (const status of terminalStatuses) expect(isActiveStatus(status)).toBe(false)
      expect(isActiveStatus(undefined)).toBe(false)
    })

    it('detects terminal statuses and derives cancelability', () => {
      for (const status of terminalStatuses) {
        expect(isTerminalTask({ status })).toBe(true)
        expect(isCancelableTask({ status })).toBe(false)
      }
      for (const status of [...activeStatuses, 'paused']) {
        expect(isTerminalTask({ status })).toBe(false)
        expect(isCancelableTask({ status })).toBe(true)
      }
      expect(isTerminalTask(null)).toBe(false)
      expect(isCancelableTask(undefined)).toBe(true)
    })

    it('only resumes paused tasks without a pending pause request', () => {
      expect(canResumeTask({ status: 'paused' })).toBe(true)
      expect(canResumeTask({ status: 'paused', pauseRequested: true })).toBe(false)
      expect(canResumeTask({ status: 'queued' })).toBe(false)
      expect(canResumeTask({ status: 'retrying' })).toBe(false)
      expect(canResumeTask({ status: 'done' })).toBe(false)
    })
  })

  describe('queue pause eligibility', () => {
    it('allows queued and retrying tasks without queue status', () => {
      expect(canPauseQueue({ status: 'queued' })).toBe(true)
      expect(canPauseQueue({ status: 'retrying' })).toBe(true)
      expect(canPauseQueue({ status: 'queued', queueStatus: 'queued' })).toBe(true)
      expect(canPauseQueue({ status: 'retrying', queueStatus: 'retrying' })).toBe(true)
    })

    it('rejects paused, terminal, and pause-requested tasks', () => {
      expect(canPauseQueue({ status: 'paused' })).toBe(false)
      expect(canPauseQueue({ status: 'queued', pauseRequested: true })).toBe(false)
      expect(canPauseQueue({ status: 'queued', queueStatus: 'paused' })).toBe(false)
      for (const status of terminalStatuses) {
        expect(canPauseQueue({ status })).toBe(false)
      }
    })

    it('only allows running ASR tasks that are not in late pipeline stages', () => {
      expect(canPauseQueue({ status: 'transcribing', queueStatus: 'running', sourceType: 'asr' })).toBe(true)
      expect(canPauseQueue({ status: 'extracting', queueStatus: 'running', sourceType: 'asr' })).toBe(true)
      expect(canPauseQueue({ status: 'transcribing', queueStatus: 'running', sourceType: 'embedded' })).toBe(false)
      expect(canPauseQueue({ status: 'parsing', queueStatus: 'running', sourceType: 'asr' })).toBe(false)
      expect(canPauseQueue({ status: 'translating', queueStatus: 'running', sourceType: 'asr' })).toBe(false)
      expect(canPauseQueue({ status: 'exporting', queueStatus: 'running', sourceType: 'asr' })).toBe(false)
    })
  })

  describe('queue priority eligibility', () => {
    it('prefers queue status when present', () => {
      expect(canChangeQueuePriority({ status: 'translating', queueStatus: 'queued' })).toBe(true)
      expect(canChangeQueuePriority({ status: 'translating', queueStatus: 'paused' })).toBe(true)
      expect(canChangeQueuePriority({ status: 'queued', queueStatus: 'running' })).toBe(false)
      expect(canChangeQueuePriority({ status: 'queued', queueStatus: 'scheduled' })).toBe(false)
    })

    it('falls back to the task status without queue status', () => {
      expect(canChangeQueuePriority({ status: 'queued' })).toBe(true)
      expect(canChangeQueuePriority({ status: 'paused' })).toBe(true)
      expect(canChangeQueuePriority({ status: 'retrying' })).toBe(false)
      expect(canChangeQueuePriority({ status: 'done' })).toBe(false)
    })
  })

  describe('pause pending and status badges', () => {
    it('marks pause requests as pending until the task is paused', () => {
      expect(isPausePending({ status: 'queued', pauseRequested: true })).toBe(true)
      expect(isPausePending({ status: 'paused', pauseRequested: true })).toBe(false)
      expect(isPausePending({ status: 'queued' })).toBe(false)
    })

    it('shows a paused badge while a pause is pending', () => {
      const task = { status: 'translating', pauseRequested: true }
      expect(statusBadgeStatus(task)).toBe('paused')
      expect(statusBadgeLabel(task)).toBe('暂停中')
    })

    it('keeps the original status and no custom label otherwise', () => {
      expect(statusBadgeStatus({ status: 'retrying' })).toBe('retrying')
      expect(statusBadgeLabel({ status: 'retrying' })).toBeUndefined()
      expect(statusBadgeStatus(null)).toBeUndefined()
      expect(statusBadgeLabel(null)).toBeUndefined()
    })
  })
})
