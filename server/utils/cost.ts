import { useDb } from './db'
import { ConfigService } from './config'
import { logger } from './logger'
import { getDatePartsInTimeZone, resolveServerTimeZone, toDbUtcTimestamp, zonedDateTimeToUtc } from '~~/shared/time'
import type { CostSummary } from '../../types'

function monthKey(timeZone: string, value = new Date()) {
  const parts = getDatePartsInTimeZone(value, timeZone)
  if (!parts) return ''
  return `${parts.year}-${String(parts.month).padStart(2, '0')}`
}

function monthBounds(month: string | undefined, timeZone: string) {
  const selected = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : monthKey(timeZone)
  const [year, monthNumber] = selected.split('-').map(Number)
  const nextYear = monthNumber === 12 ? year! + 1 : year!
  const nextMonth = monthNumber === 12 ? 1 : monthNumber! + 1
  const start = zonedDateTimeToUtc(year!, monthNumber!, 1, 0, 0, 0, timeZone)
  const end = zonedDateTimeToUtc(nextYear, nextMonth, 1, 0, 0, 0, timeZone)
  return { month: selected, start: toDbUtcTimestamp(start)!, end: toDbUtcTimestamp(end)! }
}

function tokenCost(promptTokens: number, completionTokens: number, promptPer1M: number, completionPer1M: number) {
  return (Math.max(0, promptTokens) / 1_000_000) * Math.max(0, promptPer1M)
    + (Math.max(0, completionTokens) / 1_000_000) * Math.max(0, completionPer1M)
}

export const CostService = {
  async summary(month?: string): Promise<CostSummary> {
    const config = await ConfigService.getConfig()
    const timeZone = resolveServerTimeZone()
    const bounds = monthBounds(month, timeZone)
    const budgetEnabled = config.costBudgetEnabled === true
    const budgetUsd = Math.max(0, Number(config.costBudgetMonthlyUsd || 0))
    const empty: CostSummary = {
      month: bounds.month,
      budgetEnabled,
      budgetUsd,
      spentUsd: 0,
      remainingUsd: budgetUsd,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      taskCount: 0,
      byModel: []
    }
    try {
      const db = useDb()
      const rows = db.prepare(`
        SELECT model,
          COUNT(*) AS tasks,
          COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
          COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
          COALESCE(SUM(total_tokens), 0) AS total_tokens,
          COALESCE(SUM(cost_usd), 0) AS cost_usd
        FROM cost_usage
        WHERE created_at >= ? AND created_at < ?
        GROUP BY model
        ORDER BY cost_usd DESC
      `).all(bounds.start, bounds.end) as any[]
      for (const row of rows) {
        const promptTokens = Number(row.prompt_tokens || 0)
        const completionTokens = Number(row.completion_tokens || 0)
        const totalTokens = Number(row.total_tokens || promptTokens + completionTokens)
        const costUsd = Number(row.cost_usd || 0)
        empty.promptTokens += promptTokens
        empty.completionTokens += completionTokens
        empty.totalTokens += totalTokens
        empty.taskCount += Number(row.tasks || 0)
        empty.spentUsd += costUsd
        empty.byModel.push({
          model: String(row.model || 'unknown'),
          tasks: Number(row.tasks || 0),
          totalTokens,
          costUsd
        })
      }
    } catch {
      // Cost history is optional on partially initialized databases.
    }
    empty.spentUsd = Math.round(empty.spentUsd * 1_000_000) / 1_000_000
    empty.remainingUsd = budgetEnabled ? Math.max(0, budgetUsd - empty.spentUsd) : budgetUsd
    return empty
  },

  async recordTaskCost(taskId: string): Promise<CostSummary> {
    const config = await ConfigService.getConfig()
    try {
      const db = useDb()
      // Attribute the task-level cost row to the model actually used for most
      // responses, falling back to the requested task model when no response
      // metadata is available. Token totals stay at task scope so one cost row
      // continues to represent the whole task.
      const modelRow = db.prepare(`
        SELECT
          (SELECT model FROM task_responses
           WHERE task_id = ? AND model IS NOT NULL AND TRIM(model) <> ''
           GROUP BY model
           ORDER BY COUNT(*) DESC, model ASC
           LIMIT 1) AS response_model,
          (SELECT model FROM tasks WHERE task_id = ?) AS task_model
      `).get(taskId, taskId) as { response_model?: string | null, task_model?: string | null } | undefined
      const usage = db.prepare(`
        SELECT
          COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
          COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
          COALESCE(SUM(total_tokens), 0) AS total_tokens
        FROM task_responses WHERE task_id = ?
      `).get(taskId) as any
      const promptTokens = Number(usage?.prompt_tokens || 0)
      const completionTokens = Number(usage?.completion_tokens || 0)
      const totalTokens = Number(usage?.total_tokens || promptTokens + completionTokens)
      const costUsd = tokenCost(
        promptTokens,
        completionTokens,
        Number(config.costPricePromptPer1M || 0),
        Number(config.costPriceCompletionPer1M || 0)
      )
      const model = String(modelRow?.response_model || modelRow?.task_model || '')
      db.prepare(`
        INSERT INTO cost_usage (task_id, model, prompt_tokens, completion_tokens, total_tokens, cost_usd, created_at)
        VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(task_id) DO UPDATE SET
          model=excluded.model, prompt_tokens=excluded.prompt_tokens,
          completion_tokens=excluded.completion_tokens, total_tokens=excluded.total_tokens,
          cost_usd=excluded.cost_usd
      `).run(taskId, model, promptTokens, completionTokens, totalTokens, Math.round(costUsd * 1_000_000) / 1_000_000)
      // created_at is intentionally not updated on conflict: recalculating a task
      // after a month rollover keeps it attributed to its original month.
    } catch (error: any) {
      logger.warn({ err: { message: error?.message || String(error) }, taskId }, 'failed to record task cost')
    }
    return this.summary()
  },

  async checkBudget(): Promise<{ allowed: boolean, summary: CostSummary, message?: string }> {
    const summary = await this.summary()
    if (!summary.budgetEnabled || summary.budgetUsd <= 0) return { allowed: true, summary }
    const allowed = summary.spentUsd < summary.budgetUsd
    return {
      allowed,
      summary,
      message: allowed
        ? undefined
        : `本月翻译预算已用完（已用 $${summary.spentUsd.toFixed(4)} / 上限 $${summary.budgetUsd.toFixed(2)}）`
    }
  },


  tokenCost
}
