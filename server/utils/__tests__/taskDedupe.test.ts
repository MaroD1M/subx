import { describe, expect, it, vi } from 'vitest'
import { ACTIVE_TASK_STATUSES, findActiveTaskDuplicate, isActiveTaskStatus, serializeTrackPolicy } from '../taskDedupe'

function makeDb(row: { task_id?: string } | undefined) {
  const get = vi.fn(() => row)
  return { db: { prepare: vi.fn(() => ({ get })) }, get }
}

describe('task deduplication', () => {
  it('looks up active tasks by file, root, output and target', () => {
    const { db, get } = makeDb({ task_id: 'existing-task' })
    const result = findActiveTaskDuplicate(db as any, {
      filePath: 'Shows/Demo.mkv',
      rootId: 'root-1',
      targetLanguage: 'zh-CN',
      outputMode: 'translated',
      subtitleFormat: 'srt'
    })

    expect(result).toBe('existing-task')
    const args = get.mock.calls[0] as any[]
    expect(args[0]).toBe('Shows/Demo.mkv')
    expect(args[1]).toBe('root-1')
    expect(args).toContain('translating')
    expect(args.at(-1)).toBe('zh-CN')
  })

  it('returns null when no active task matches', () => {
    const { db } = makeDb(undefined)
    const result = findActiveTaskDuplicate(db as any, {
      filePath: 'Shows/Demo.mkv',
      targetLanguage: 'zh-CN',
      outputMode: 'translated',
      subtitleFormat: 'srt'
    })
    expect(result).toBeNull()
  })

  it('matches ASS tasks by exact structured style', () => {
    const { db, get } = makeDb({ task_id: 'styled-task' })
    const result = findActiveTaskDuplicate(db as any, {
      filePath: 'Shows/Demo.mkv',
      targetLanguage: 'zh-CN',
      outputMode: 'bilingual',
      subtitleFormat: 'ass',
      subtitleStyleJson: '{"presetId":"bilingual_cinema"}'
    })

    expect(result).toBe('styled-task')
    const args = get.mock.calls[0] as any[]
    expect(args).toContain('{"presetId":"bilingual_cinema"}')
  })

  it('matches bilingual tasks by layout', () => {
    const { db, get } = makeDb({ task_id: 'layout-task' })
    const result = findActiveTaskDuplicate(db as any, {
      filePath: 'Shows/Demo.mkv',
      targetLanguage: 'zh-CN',
      outputMode: 'bilingual',
      subtitleFormat: 'ass',
      subtitleStyleJson: '{"presetId":"bilingual_simple"}',
      bilingualLayout: 'original_first'
    })

    expect(result).toBe('layout-task')
    const args = get.mock.calls[0] as any[]
    expect(args).toContain('original_first')
  })

  it('includes source track policy model prompt and force flags in the lookup', () => {
    const { db, get } = makeDb({ task_id: 'scoped-task' })
    const trackPolicy = { subtitleLanguage: 'zh', subtitleTrackIndex: 2, audioTrackIndex: 1 }
    const result = findActiveTaskDuplicate(db as any, {
      filePath: 'Shows/Demo.mkv',
      rootId: 'root-1',
      sourceType: 'embedded',
      trackIndex: 2,
      trackPolicy,
      model: 'model-a',
      stylePrompt: 'keep names',
      forceRetranslate: true,
      targetLanguage: 'zh-CN',
      outputMode: 'translated',
      subtitleFormat: 'srt'
    })

    expect(result).toBe('scoped-task')
    const args = get.mock.calls[0] as any[]
    expect(args).toContain('embedded')
    expect(args).toContain(2)
    expect(args).toContain('model-a')
    expect(args).toContain('keep names')
    expect(args).toContain(serializeTrackPolicy(trackPolicy))
    expect(args).toContain(1)
  })

  it('distinguishes track changes, models and forced retranslation keys', () => {
    const { db, get } = makeDb(undefined)
    const base = {
      filePath: 'Shows/Demo.mkv',
      rootId: 'root-1',
      sourceType: 'embedded',
      trackIndex: 0,
      model: 'model-a',
      stylePrompt: 'prompt',
      forceRetranslate: false,
      targetLanguage: 'zh-CN',
      outputMode: 'translated',
      subtitleFormat: 'srt'
    }

    findActiveTaskDuplicate(db as any, base)
    const firstArgs = get.mock.calls[0] as any[]
    findActiveTaskDuplicate(db as any, { ...base, trackIndex: 1 })
    const secondArgs = get.mock.calls[1] as any[]
    findActiveTaskDuplicate(db as any, { ...base, model: 'model-b' })
    const thirdArgs = get.mock.calls[2] as any[]
    findActiveTaskDuplicate(db as any, { ...base, forceRetranslate: true })
    const fourthArgs = get.mock.calls[3] as any[]

    expect(firstArgs).not.toEqual(secondArgs)
    expect(firstArgs).not.toEqual(thirdArgs)
    expect(firstArgs).not.toEqual(fourthArgs)
  })

  it('recognizes active task statuses', () => {
    expect(isActiveTaskStatus({ status: 'translating' } as any)).toBe(true)
    expect(isActiveTaskStatus({ status: 'retrying' } as any)).toBe(true)
    expect(isActiveTaskStatus({ status: 'paused' } as any)).toBe(false)
    expect(isActiveTaskStatus({ status: 'done' } as any)).toBe(false)
    expect(ACTIVE_TASK_STATUSES).toContain('queued')
    expect(ACTIVE_TASK_STATUSES).toContain('retrying')
  })

  it('treats retrying as active when deduplicating against persisted tasks', () => {
    const { db, get } = makeDb({ task_id: 'retrying-task' })

    expect(isActiveTaskStatus('retrying')).toBe(true)
    expect(isActiveTaskStatus({ status: 'retrying' } as any)).toBe(true)
    for (const status of ['done', 'review', 'error', 'cancelled', 'paused']) {
      expect(isActiveTaskStatus({ status } as any)).toBe(false)
    }

    const result = findActiveTaskDuplicate(db as any, {
      filePath: 'Shows/Demo.mkv',
      targetLanguage: 'zh-CN',
      outputMode: 'translated',
      subtitleFormat: 'srt'
    })

    expect(result).toBe('retrying-task')
    expect((get.mock.calls[0] as any[])).toContain('retrying')
  })
})
