import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const originalTimeZone = process.env.TZ

let statusRows: Array<{ status: string, count: number }> = []
let activityRows: any[] = []
let durationRows: any[] = []
let activityQuery: { sql: string, params: any[] } | null = null

const mockDb = {
  prepare(sql: string) {
    return {
      all: (...params: any[]) => {
        if (sql.includes('GROUP BY status')) return statusRows
        if (sql.includes('FROM tasks') && sql.includes('created_at >=')) {
          activityQuery = { sql, params }
          return activityRows
        }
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
    process.env.TZ = 'Asia/Shanghai'
    statusRows = []
    activityRows = []
    durationRows = []
    activityQuery = null
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  afterAll(() => {
    if (originalTimeZone === undefined) delete process.env.TZ
    else process.env.TZ = originalTimeZone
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

  it('queries activity with matching UTC boundaries and includes created tasks per local day', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-08T02:00:00Z'))
    activityRows = [
      { status: 'done', created_at: '2026-01-07 20:00:00', finished_at: '2026-01-08T03:00:00.000Z', updated_at: null },
      { status: 'error', created_at: '2026-01-02 01:00:00', finished_at: '2026-01-02T02:00:00.000Z', updated_at: null }
    ]
    const { buildOperationsRuntimeOverview } = await import('../operationsOverview')

    const overview = await buildOperationsRuntimeOverview()

    expect(activityQuery?.params).toEqual(['2026-01-01 16:00:00', '2026-01-01T16:00:00.000Z'])
    const byDate = Object.fromEntries(overview.activity.map(item => [item.date, item]))
    expect(byDate['2026-01-08']).toMatchObject({ created: 1, done: 1, failed: 0 })
    expect(byDate['2026-01-02']).toMatchObject({ created: 1, done: 0, failed: 1 })
  })

  it('keeps the seven activity buckets empty when there is no recent activity', async () => {
    const { buildOperationsRuntimeOverview } = await import('../operationsOverview')

    const overview = await buildOperationsRuntimeOverview()

    expect(overview.activity).toHaveLength(7)
    expect(overview.activity.every(item => item.created + item.done + item.failed === 0)).toBe(true)
  })
})
