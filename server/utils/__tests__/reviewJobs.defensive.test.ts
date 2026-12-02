import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

vi.mock('../reviewRetranslate', () => ({
  runReviewRetranslate: vi.fn()
}))

vi.mock('../reviewAb', () => ({
  runReviewAb: vi.fn()
}))

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-review-jobs-defensive-'))
let db: any
let ReviewJobService: typeof import('../reviewJobs').ReviewJobService
let runReviewRetranslate: ReturnType<typeof vi.fn>

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: any) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'test.db')
  db = (await import('../db')).useDb()
  ReviewJobService = (await import('../reviewJobs')).ReviewJobService
  runReviewRetranslate = vi.mocked((await import('../reviewRetranslate')).runReviewRetranslate)
})

afterAll(() => {
  try { db?.close?.() } catch { /* ignore */ }
  vi.unstubAllGlobals()
  rmSync(tempRoot, { recursive: true, force: true })
})

beforeEach(() => {
  db.prepare('DELETE FROM review_jobs').run()
  runReviewRetranslate.mockReset()
})

describe('review job recovery safety', () => {
  it('does not recover a stale running job that this process is still executing', async () => {
    const pending = deferred<any>()
    runReviewRetranslate.mockReturnValueOnce(pending.promise)

    const job = ReviewJobService.create('local-running-task', ['1'])
    expect(job).toBeTruthy()
    await expect.poll(() => ReviewJobService.get(job!.id)?.status, { timeout: 2000 }).toBe('running')

    db.prepare("UPDATE review_jobs SET updated_at = datetime('now', '-2 hours') WHERE id = ?").run(job!.id)
    ReviewJobService.recoverInterrupted({ kick: false })

    expect(db.prepare('SELECT status, started_at FROM review_jobs WHERE id = ?').get(job!.id))
      .toMatchObject({ status: 'running' })
    expect((db.prepare('SELECT started_at FROM review_jobs WHERE id = ?').get(job!.id) as any)?.started_at)
      .toBeTruthy()

    pending.resolve({ entries: [], updated: 0 })
    await expect.poll(() => ReviewJobService.get(job!.id)?.status, { timeout: 2000 }).toBe('done')
  })

  it('does not persist completion after the running job was discarded to cancelled', async () => {
    const pending = deferred<any>()
    runReviewRetranslate.mockReturnValueOnce(pending.promise)

    const job = ReviewJobService.create('discard-running-task', ['1'])
    expect(job).toBeTruthy()
    await expect.poll(() => ReviewJobService.get(job!.id)?.status, { timeout: 2000 }).toBe('running')

    db.prepare(`
      UPDATE review_jobs
      SET status = 'cancelled', error = '翻译成果已放弃', finished_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `).run(job!.id)

    pending.resolve({ entries: [{ subtitleId: '1', failed: false }], updated: 1 })
    await new Promise(resolve => setTimeout(resolve, 50))

    const row = db.prepare('SELECT status, result_json, error FROM review_jobs WHERE id = ?').get(job!.id) as any
    expect(row.status).toBe('cancelled')
    expect(row.result_json).toBeNull()
    expect(row.error).toBe('翻译成果已放弃')
  })
})
