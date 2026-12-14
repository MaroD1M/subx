export type TaskLogCategory = 'system' | 'translation' | 'export' | 'error' | 'process'

export function resolveTaskLogCategory(
  step: string | null,
  level: 'info' | 'error' | 'warn',
  message: string
): TaskLogCategory {
  if (level === 'error' || step === 'error' || /\b(?:error|failed|failure)\b|失败|错误|异常|取消/i.test(message)) {
    return 'error'
  }
  if (step === 'exporting' || /导出|保存|输出文件/i.test(message)) return 'export'
  if (step === 'translating' || /翻译|文本块|chunk|tokens|模型|术语表|风格/i.test(message)) return 'translation'
  if (
    step === 'queued'
    || step === 'probing'
    || step === 'extracting'
    || step === 'extracting_audio'
    || step === 'transcribing'
    || step === 'ocr'
    || step === 'parsing'
    || /提取|解析|SRT|字幕|初始化|队列|创建|语音识别/i.test(message)
  ) {
    return 'system'
  }
  return 'process'
}

import { appendFile } from 'fs/promises'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { formatLogTimestamp } from '~~/shared/time'
import { useDb } from './db'
import { logger } from './logger'
import { isTaskCancelled } from './taskState'

const LOG_DIR = join(process.cwd(), 'db', 'logs')
let logDirReady = false

function ensureLogDir() {
  if (logDirReady) return
  mkdirSync(LOG_DIR, { recursive: true })
  logDirReady = true
}

export function writeTaskLog(taskId: string, step: string | null, level: 'info' | 'error' | 'warn', message: string, category?: TaskLogCategory): number | null {
  if (isTaskCancelled(taskId) && step !== 'cancelled' && step !== 'error') {
    return null
  }
  const resolvedCategory = category || resolveTaskLogCategory(step, level, message)
  let logId: number | null = null
  try {
    const db = useDb()
    const info = db.prepare("INSERT INTO task_logs (task_id, step, category, level, message, created_at) VALUES (?, ?, ?, ?, ?, datetime('now'))")
      .run(taskId, step, resolvedCategory, level, message)
    logId = Number(info?.lastInsertRowid) || null
  } catch (error) {
    logger.error({ err: error, taskId, step, level }, 'failed to write task log to database')
  }

  try {
    ensureLogDir()
    const logFile = join(LOG_DIR, `task_${taskId}.log`)
    const ts = formatLogTimestamp(new Date())
    void appendFile(logFile, `[${ts}] [${level.toUpperCase()}] [${step || '-'}] ${message}\n`)
      .catch(() => { /* best effort */ })
  } catch (error) {
    logger.error({ err: error, taskId }, 'failed to append task log file')
  }
  return logId
}
