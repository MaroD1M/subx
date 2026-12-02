import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { CostService } from '../cost'

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-cost-'))
let db: any

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'test.db')
  db = (await import('../db')).useDb()
})

afterAll(() => {
  try { db?.close?.() } catch { /* ignore */ }
  rmSync(tempRoot, { recursive: true, force: true })
})

describe('cost pricing', () => {
  it('calculates per-million token costs', () => {
    expect(CostService.tokenCost(1_000_000, 500_000, 2, 8)).toBe(6)
    expect(CostService.tokenCost(0, 0, 2, 8)).toBe(0)
  })
})

describe('cost attribution', () => {
  it('attributes the task row to the actual response model with task-level totals', async () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('cost-task', '/tmp/cost.srt', 'requested-model', 'done')").run()
    db.prepare("INSERT INTO task_responses (task_id, chunk_index, model, prompt_tokens, completion_tokens, total_tokens) VALUES ('cost-task', 0, 'actual-model', 100, 50, 150)").run()
    db.prepare("INSERT INTO task_responses (task_id, chunk_index, model, prompt_tokens, completion_tokens, total_tokens) VALUES ('cost-task', 1, 'actual-model', 200, 100, 300)").run()

    await CostService.recordTaskCost('cost-task')

    const row = db.prepare("SELECT model, prompt_tokens, completion_tokens, total_tokens FROM cost_usage WHERE task_id = 'cost-task'").get() as any
    expect(row).toMatchObject({
      model: 'actual-model',
      prompt_tokens: 300,
      completion_tokens: 150,
      total_tokens: 450
    })
  })

  it('falls back to the task model when responses have no model metadata', async () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('cost-fallback', '/tmp/fallback.srt', 'task-model', 'done')").run()
    db.prepare("INSERT INTO task_responses (task_id, chunk_index, model, prompt_tokens, completion_tokens, total_tokens) VALUES ('cost-fallback', 0, NULL, 10, 5, 15)").run()

    await CostService.recordTaskCost('cost-fallback')

    expect((db.prepare("SELECT model FROM cost_usage WHERE task_id = 'cost-fallback'").get() as any).model).toBe('task-model')
  })

  it('uses the configured timezone for monthly cost boundaries', async () => {
    const previousTz = process.env.TZ
    const previousPublic = process.env.NUXT_PUBLIC_TIME_ZONE
    try {
      process.env.TZ = 'UTC'
      process.env.NUXT_PUBLIC_TIME_ZONE = 'Asia/Shanghai'
      db.prepare("INSERT INTO cost_usage (task_id, model, prompt_tokens, completion_tokens, total_tokens, cost_usd, created_at) VALUES ('cost-tz-in', 'm', 1, 1, 2, 1.5, '2026-01-31 16:00:00')").run()
      db.prepare("INSERT INTO cost_usage (task_id, model, prompt_tokens, completion_tokens, total_tokens, cost_usd, created_at) VALUES ('cost-tz-out', 'm', 1, 1, 2, 9, '2026-01-31 15:59:59')").run()

      const summary = await CostService.summary('2026-02')

      expect(summary.month).toBe('2026-02')
      expect(summary.spentUsd).toBe(1.5)
      expect(summary.taskCount).toBe(1)
    } finally {
      if (previousTz === undefined) delete process.env.TZ
      else process.env.TZ = previousTz
      if (previousPublic === undefined) delete process.env.NUXT_PUBLIC_TIME_ZONE
      else process.env.NUXT_PUBLIC_TIME_ZONE = previousPublic
    }
  })

  it('keeps the original created_at when recalculating across a month rollover', async () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('cost-month', '/tmp/month.srt', 'm', 'done')").run()
    db.prepare("INSERT INTO task_responses (task_id, chunk_index, model, prompt_tokens, completion_tokens, total_tokens) VALUES ('cost-month', 0, 'm', 10, 5, 15)").run()

    await CostService.recordTaskCost('cost-month')
    db.prepare("UPDATE cost_usage SET created_at = '2026-01-15 00:00:00' WHERE task_id = 'cost-month'").run()

    await CostService.recordTaskCost('cost-month')

    expect((db.prepare("SELECT created_at FROM cost_usage WHERE task_id = 'cost-month'").get() as any).created_at).toBe('2026-01-15 00:00:00')
  })
})
