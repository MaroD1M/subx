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

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-review-jobs-claim-'))
let db: any
let ReviewJobService: typeof import('../reviewJobs').ReviewJobService

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'test.db')
  db = (await import('../db')).useDb()
  ReviewJobService = (await import('../reviewJobs')).ReviewJobService
})

afterAll(() => {
  try { db?.close?.() } catch { /* ignore */ }
  rmSync(tempRoot, { recursive: true, force: true })
})

beforeEach(() => {
  db.prepare('DELETE FROM review_jobs').run()
})

describe('review job claim', () => {
  it('claims the latest merged ids instead of a stale pre-claim snapshot', async () => {
    db.prepare(`
      INSERT INTO review_jobs (id, task_id, subtitle_ids_json, status, kind, options_json, total, completed, created_at, updated_at)
      VALUES ('claim-seed', 'claim-task', '["1"]', 'queued', 'retranslate', '{}', 1, 0, datetime('now'), datetime('now'))
    `).run()
    ReviewJobService.create('claim-task', ['2'])

    await new Promise(resolve => setTimeout(resolve, 0))
    const row = db.prepare(`
      SELECT subtitle_ids_json, total FROM review_jobs
      WHERE task_id = 'claim-task' AND status = 'running'
    `).get() as any
    expect(JSON.parse(String(row.subtitle_ids_json)).sort()).toEqual(['1', '2'])
    expect(Number(row.total)).toBe(2)
  })

  it('only recovers stale running jobs and never healthy ones', async () => {
    db.prepare(`
      INSERT INTO review_jobs (id, task_id, subtitle_ids_json, status, kind, options_json, total, completed, created_at, updated_at, started_at)
      VALUES ('stale-job', 'stale-task', '["1"]', 'running', 'retranslate', '{}', 1, 0, datetime('now', '-2 hours'), datetime('now', '-2 hours'), datetime('now', '-2 hours'))
    `).run()
    db.prepare(`
      INSERT INTO review_jobs (id, task_id, subtitle_ids_json, status, kind, options_json, total, completed, created_at, updated_at, started_at)
      VALUES ('healthy-job', 'healthy-task', '["1"]', 'running', 'retranslate', '{}', 1, 0, datetime('now'), datetime('now'), datetime('now'))
    `).run()

    ReviewJobService.recoverInterrupted({ kick: false })

    expect(db.prepare("SELECT status, started_at FROM review_jobs WHERE id = 'stale-job'").get())
      .toEqual({ status: 'queued', started_at: null })
    expect(db.prepare("SELECT status FROM review_jobs WHERE id = 'healthy-job'").get()).toEqual({ status: 'running' })
  })
})
