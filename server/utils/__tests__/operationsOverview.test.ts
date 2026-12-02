import { beforeEach, describe, expect, it, vi } from 'vitest'

let statusRows: Array<{ status: string, count: number }> = []
let durationRows: any[] = []

const mockDb = {
  prepare(sql: string) {
    return {
      all: () => {
        if (sql.includes('GROUP BY status')) return statusRows
        if (sql.includes('FROM tasks') && sql.includes('created_at >=')) return []
        if (sql.includes('active_total_ms') && sql.includes("status = 'done'")) return durationRows
        return []
      },
      get: () => undefined
    }
  }
}

vi.mock('../db', () => ({ useDb: () => mockDb }))
vi.mock('../config', () => ({ ConfigService: { getConfig: vi.fn(async () => ({ concurrency: 2, targetLanguage: 'zh-CN' })) } }))
vi.mock('../cost', () => ({ CostService: { summary: vi.fn(async () => ({})) } }))
vi.mock('../translationMemory', () => ({ TranslationMemoryService: { stats: vi.fn(() => ({ total: 0, byLanguage: [] })) } }))
vi.mock('../libraryCoverage', () => ({ getCoverageIndexSummary: vi.fn(() => ({ available: false, total: 0, done: 0, missing: 0, review: 0, processing: 0, failed: 0, ignored: 0 })) }))

describe('operations overview', () => {
  beforeEach(() => {
    statusRows = []
    durationRows = []
  })

  it('buckets paused and retrying tasks and does not subtract paused time twice', async () => {
    statusRows = [
      { status: 'queued', count: 2 },
      { status: 'retrying', count: 1 },
      { status: 'paused', count: 1 },
      { status: 'translating', count: 1 },
      { status: 'done', count: 2 }
    ]
    durationRows = [
      { active_total_ms: 100_000, paused_total_ms: 40_000, started_at: null, finished_at: null },
      { active_total_ms: 100_000, paused_total_ms: 40_000, started_at: null, finished_at: null }
    ]
    const { buildOperationsRuntimeOverview } = await import('../operationsOverview')

    const overview = await buildOperationsRuntimeOverview()

    expect(overview.tasks).toMatchObject({ queued: 4, active: 1, done: 2, total: 7 })
    expect(overview.queue.avgDurationMs).toBe(100_000)
    expect(overview.queue.etaSeconds).toBe(200)
    expect(overview.queue.running).toBe(1)
  })
})
