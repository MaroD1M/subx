import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

vi.mock('../reviewRetranslate', () => ({
  runReviewRetranslate: vi.fn(() => new Promise(() => {}))
}))

vi.mock('../reviewAb', () => ({
  runReviewAb: vi.fn(() => new Promise(() => {}))
}))

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-review-jobs-'))
let db: any
let ReviewJobService: typeof import('../reviewJobs').ReviewJobService

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'test.db')
  db = (await import('../db')).useDb()
  ReviewJobService = (await import('../reviewJobs')).ReviewJobService
})

afterAll(() => {
  try { db?.close?.() } catch { /* ignore */ }
  vi.unstubAllGlobals()
  rmSync(tempRoot, { recursive: true, force: true })
})

beforeEach(() => {
  db.prepare('DELETE FROM review_jobs').run()
})

function activeIds(taskId: string, kind = 'retranslate') {
  const rows = db.prepare(`
    SELECT subtitle_ids_json FROM review_jobs
    WHERE task_id = ? AND kind = ? AND status IN ('queued', 'running')
  `).all(taskId, kind) as any[]
  const ids = rows.flatMap(row => {
    try { return JSON.parse(String(row.subtitle_ids_json || '[]')) as string[] } catch { return [] }
  })
  return Array.from(new Set(ids.map(String))).sort()
}

function activeRows(taskId: string, kind = 'retranslate') {
  return db.prepare(`
    SELECT id, status, subtitle_ids_json, total FROM review_jobs
    WHERE task_id = ? AND kind = ? AND status IN ('queued', 'running')
    ORDER BY created_at ASC, id ASC
  `).all(taskId, kind) as any[]
}

describe('review job creation', () => {
  it('does not drop new subtitle ids when a job is already active', () => {
    const first = ReviewJobService.create('merge-task', ['1'])
    const second = ReviewJobService.create('merge-task', ['2', '3'])
    expect(first).toBeTruthy()
    expect(second).toBeTruthy()
    expect(activeIds('merge-task')).toEqual(['1', '2', '3'])
  })

  it('merges ids into an existing queued job without losing ids', () => {
    db.prepare(`
      INSERT INTO review_jobs (id, task_id, subtitle_ids_json, status, kind, options_json, total, completed, created_at, updated_at)
      VALUES ('seed-queued', 'queued-merge-task', '["1"]', 'queued', 'retranslate', '{}', 1, 0, datetime('now', '-10 seconds'), datetime('now'))
    `).run()
    const job = ReviewJobService.create('queued-merge-task', ['2', '3'])
    expect(job).toBeTruthy()
    expect(activeIds('queued-merge-task')).toEqual(['1', '2', '3'])
    const rows = activeRows('queued-merge-task')
    expect(rows).toHaveLength(1)
    expect(Number(rows[0].total)).toBe(3)
  })

  it('keeps the union of ids across concurrent create calls', () => {
    const first = ReviewJobService.create('concurrent-task', ['1', '2'])
    const second = ReviewJobService.create('concurrent-task', ['3', '4'])
    expect(first).toBeTruthy()
    expect(second).toBeTruthy()
    expect(activeIds('concurrent-task')).toEqual(['1', '2', '3', '4'])
  })

  it('serializes concurrent create calls without losing any ids', async () => {
    await Promise.all(Array.from({ length: 8 }, (_, index) => Promise.resolve().then(() => {
      ReviewJobService.create('parallel-task', [String(index + 1)])
    })))
    expect(activeIds('parallel-task')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8'])
  })

  it('only returns retranslate jobs from latestForTask by default', () => {
    db.prepare(`
      INSERT INTO review_jobs (id, task_id, subtitle_ids_json, status, kind, options_json, total, completed, created_at, updated_at)
      VALUES ('latest-retranslate', 'latest-task', '["1"]', 'done', 'retranslate', '{}', 1, 1, datetime('now', '-20 seconds'), datetime('now'))
    `).run()
    db.prepare(`
      INSERT INTO review_jobs (id, task_id, subtitle_ids_json, status, kind, options_json, total, completed, created_at, updated_at)
      VALUES ('latest-ab', 'latest-task', '["1"]', 'done', 'ab', '{}', 1, 1, datetime('now'), datetime('now'))
    `).run()

    expect(ReviewJobService.latestForTask('latest-task')?.id).toBe('latest-retranslate')
    expect(ReviewJobService.latestForTask('latest-task', 'ab')?.id).toBe('latest-ab')
    expect(ReviewJobService.latestForTask('latest-task', null)?.id).toBe('latest-ab')
  })
})

describe('review patch transaction', () => {
  async function loadHandler() {
    vi.stubGlobal('defineEventHandler', (handler: any) => handler)
    vi.stubGlobal('getRouterParam', () => 'patch-task')
    vi.stubGlobal('createError', (options: any) => Object.assign(new Error(options?.message || 'error'), options))
    return (await import('../../api/tasks/[id]/review.patch')).default as any
  }

  function seedPatchTask() {
    db.prepare(`
      INSERT OR REPLACE INTO tasks (task_id, file_path, model, status, subtitle_format, subtitle_style_preset, bilingual_layout)
      VALUES ('patch-task', '/tmp/patch.srt', 'm', 'review', 'srt', 'bilingual_simple', 'translated_first')
    `).run()
    db.prepare("DELETE FROM task_review_entries WHERE task_id = 'patch-task'").run()
    for (const [id, text] of [['1', 'One'], ['2', 'Two']]) {
      db.prepare(`
        INSERT INTO task_review_entries (task_id, subtitle_id, start_time, end_time, original_text, translated_text, final_text, review_status, review_reasons, quality_issues, sort_order)
        VALUES ('patch-task', ?, '00:00:01,000', '00:00:02,000', ?, ?, ?, 'translated', '[]', '[]', ?)
      `).run(id, text, `old-${id}`, `old-final-${id}`, Number(id) - 1)
    }
  }

  it('does not write earlier entries when a later entry fails validation', async () => {
    seedPatchTask()
    const handler = await loadHandler()
    vi.stubGlobal('readBody', async () => ({
      bilingualLayout: 'original_first',
      entries: [
        { subtitleId: '1', translatedText: 'new-1', finalText: 'new-final-1', reviewStatus: 'edited', edited: true },
        { subtitleId: '2', startTime: '00:00:03,000', endTime: '00:00:02,000' }
      ]
    }))

    await expect(handler({} as any)).rejects.toMatchObject({ statusCode: 400 })

    expect(db.prepare("SELECT translated_text, final_text FROM task_review_entries WHERE task_id = 'patch-task' AND subtitle_id = '1'").get())
      .toEqual({ translated_text: 'old-1', final_text: 'old-final-1' })
    expect(db.prepare("SELECT bilingual_layout FROM tasks WHERE task_id = 'patch-task'").get())
      .toEqual({ bilingual_layout: 'translated_first' })
  })

  it('preserves text when translatedText or finalText is omitted', async () => {
    seedPatchTask()
    const handler = await loadHandler()
    vi.stubGlobal('readBody', async () => ({
      entries: [
        { subtitleId: '1', startTime: '00:00:05,000', endTime: '00:00:06,000' }
      ]
    }))

    await expect(handler({} as any)).resolves.toMatchObject({ success: true, updated: 1 })

    expect(db.prepare("SELECT translated_text, final_text, start_time FROM task_review_entries WHERE task_id = 'patch-task' AND subtitle_id = '1'").get())
      .toEqual({ translated_text: 'old-1', final_text: 'old-final-1', start_time: '00:00:05,000' })
  })

  it('keeps edited when the patch omits it and validates against the existing other time side', async () => {
    seedPatchTask()
    db.prepare("UPDATE task_review_entries SET edited = 1 WHERE task_id = 'patch-task' AND subtitle_id = '1'").run()
    const handler = await loadHandler()
    vi.stubGlobal('readBody', async () => ({
      entries: [{ subtitleId: '1', startTime: '00:00:01,500' }]
    }))

    await expect(handler({} as any)).resolves.toMatchObject({ success: true, updated: 1 })
    expect(db.prepare("SELECT start_time, edited FROM task_review_entries WHERE task_id = 'patch-task' AND subtitle_id = '1'").get())
      .toEqual({ start_time: '00:00:01,500', edited: 1 })

    vi.stubGlobal('readBody', async () => ({
      entries: [{ subtitleId: '1', startTime: '00:00:03,000' }]
    }))
    await expect(handler({} as any)).rejects.toMatchObject({ statusCode: 400 })
    expect(db.prepare("SELECT start_time FROM task_review_entries WHERE task_id = 'patch-task' AND subtitle_id = '1'").get())
      .toEqual({ start_time: '00:00:01,500' })
  })

  it('keeps an explicitly empty final text empty', async () => {
    seedPatchTask()
    const handler = await loadHandler()
    vi.stubGlobal('readBody', async () => ({
      entries: [{ subtitleId: '1', finalText: '', edited: true }]
    }))

    await expect(handler({} as any)).resolves.toMatchObject({ success: true, updated: 1 })
    expect(db.prepare("SELECT translated_text, final_text FROM task_review_entries WHERE task_id = 'patch-task' AND subtitle_id = '1'").get())
      .toEqual({ translated_text: 'old-1', final_text: '' })
  })
})

describe('review job options', () => {
  it('creates a new queued job when A/B options are incompatible', () => {
    db.prepare(`
      INSERT INTO review_jobs (id, task_id, subtitle_ids_json, status, kind, options_json, total, completed, created_at, updated_at)
      VALUES ('ab-seed', 'ab-task', '["1"]', 'queued', 'ab', '{"model":"a"}', 1, 0, datetime('now', '-30 seconds'), datetime('now'))
    `).run()
    const job = ReviewJobService.create('ab-task', ['2'], { kind: 'ab', options: { model: 'b' } })
    expect(job?.id).not.toBe('ab-seed')
    const rows = db.prepare("SELECT options_json FROM review_jobs WHERE task_id = 'ab-task' AND status IN ('queued', 'running') ORDER BY created_at ASC").all() as any[]
    expect(rows).toHaveLength(2)
    expect(rows.map(row => JSON.parse(String(row.options_json)).model).sort()).toEqual(['a', 'b'])
  })
})
