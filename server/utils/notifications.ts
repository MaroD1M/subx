/**
 * Notification adapters and delivery queue.
 *
 * Channels store encrypted credentials; deliveries are claimed atomically,
 * retried with backoff and recovered after a crash. Notification failures must
 * never fail the main subtitle task.
 */

import type { NotificationChannel, NotificationChannelType, NotificationEvent } from '../../types'
import { useDb } from './db'
import { createHash, randomUUID } from 'crypto'
import { formatDateTime, toUtcIsoString } from '~~/shared/time'
import { ConfigService } from './config'
import { decryptSecret, encryptSecret, isEncryptedSecret } from './secret'
import { STYLE_PRESETS } from '../../shared/stylePresets'
import { DEFAULT_NOTIFICATION_EVENT_KEYS, NOTIFICATION_EVENT_KEYS, NOTIFICATION_EVENT_LABELS } from '../../shared/notificationEvents'
import { renderNotificationJsonTemplate, renderNotificationTemplate } from './notificationTemplates'
import { asString, dispatchChannel, testNotificationProxy, validateHttpUrl, type NotificationPayload } from './notificationTransport'
import { logger } from './logger'


export const NOTIFICATION_EVENTS: NotificationEvent[] = NOTIFICATION_EVENT_KEYS.filter(event => event !== 'test') as NotificationEvent[]

const SECRET_FIELDS: Record<NotificationChannelType, string[]> = {
  telegram: ['botToken'],
  smtp: ['password'],
  webhook: ['secret', 'headers'],
  ntfy: ['token'],
  discord: ['url'],
  matrix: ['accessToken'],
  wecom: ['url']
}

const EVENT_LABELS: Record<NotificationEvent, string> = NOTIFICATION_EVENT_LABELS as Record<NotificationEvent, string>

const TASK_EVENT_STATUS: Record<string, string> = {
  task_queued: '已入队',
  task_started: '处理中',
  task_retrying: '等待自动重试',
  task_done: '已完成',
  task_error: '失败',
  task_cancelled: '已取消',
  task_review_required: '待人工核对',
  low_confidence: '待人工核对'
}

const TASK_EVENT_TITLES: Record<string, string> = {
  task_queued: '⏳ SubX 任务已入队',
  task_started: '🚀 SubX 任务开始',
  task_retrying: '🔁 SubX 任务自动重试',
  task_done: '✅ SubX 任务完成',
  task_error: '❌ SubX 任务失败',
  task_cancelled: '⏹️ SubX 任务已取消',
  task_review_required: '📝 SubX 字幕待核对',
  low_confidence: '⚠️ SubX 低置信度字幕待核对'
}

const OUTPUT_MODE_LABELS: Record<string, string> = {
  translated: '仅译文',
  bilingual: '双语',
  original: '仅原文字幕'
}

const SUBTITLE_FORMAT_LABELS: Record<string, string> = {
  srt: 'SRT',
  ass: 'ASS',
  vtt: 'VTT',
  ttml: 'TTML',
  both: 'SRT + ASS'
}

const BILINGUAL_LAYOUT_LABELS: Record<string, string> = {
  translated_first: '译文在上',
  original_first: '原文在上'
}

const SOURCE_TYPE_LABELS: Record<string, string> = {
  auto: '自动判断',
  embedded: '内嵌字幕',
  external: '外挂字幕',
  asr: '语音识别',
  ocr: '图像字幕 OCR'
}

const TARGET_LANGUAGE_LABELS: Record<string, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁体中文',
  en: '英语',
  ja: '日语',
  ko: '韩语',
  es: '西班牙语',
  fr: '法语',
  de: '德语',
  ru: '俄语',
  pt: '葡萄牙语',
  it: '意大利语',
  ar: '阿拉伯语'
}

function labelOf(map: Record<string, string>, value: unknown, fallback = '-') {
  const key = asString(value)
  return key ? (map[key] || key) : fallback
}

function parseTaskDate(value: unknown): Date | null {
  const text = asString(value)
  if (!text) return null
  const normalized = text.includes('T') ? text : `${text.replace(' ', 'T')}Z`
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatElapsed(createdAt: unknown, updatedAt: unknown): string {
  const start = parseTaskDate(createdAt)
  const end = parseTaskDate(updatedAt)
  if (!start || !end || end.getTime() < start.getTime()) return ''
  const totalSeconds = Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours} 小时 ${String(minutes).padStart(2, '0')} 分`
  if (minutes > 0) return `${minutes} 分 ${String(seconds).padStart(2, '0')} 秒`
  return `${seconds} 秒`
}

function normalizeEvents(value: unknown): NotificationEvent[] {
  if (!Array.isArray(value)) return DEFAULT_NOTIFICATION_EVENT_KEYS.filter((item): item is NotificationEvent => NOTIFICATION_EVENTS.includes(item as NotificationEvent))
  const events = value
    .map(item => String(item))
    .filter((item): item is NotificationEvent => NOTIFICATION_EVENTS.includes(item as NotificationEvent))
  return Array.from(new Set(events)) as NotificationEvent[]
}

function parseHeaders(value: unknown): Record<string, string> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, val]) => [key, String(val)]))
  }
  const text = asString(value)
  if (!text) return {}
  try {
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('object')
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).map(([key, val]) => [key, String(val)]))
  } catch {
    throw new Error('Webhook Headers 必须是 JSON 对象')
  }
}

function templateFields(raw: Record<string, any>) {
  return {
    titleTemplate: asString(raw.titleTemplate),
    bodyTemplate: asString(raw.bodyTemplate),
    webhookPayloadTemplate: asString(raw.webhookPayloadTemplate),
    format: raw.format === 'markdown' ? 'markdown' : 'text'
  }
}

export function sanitizeChannelConfig(type: NotificationChannelType, input: unknown): Record<string, any> {
  const raw = (input && typeof input === 'object') ? input as Record<string, any> : {}
  if (type === 'telegram') {
    return {
      botToken: asString(raw.botToken),
      chatId: asString(raw.chatId),
      proxyUrl: validateHttpUrl(raw.proxyUrl, 'Telegram 代理地址'),
      events: normalizeEvents(raw.events),
      ...templateFields(raw)
    }
  }
  if (type === 'smtp') {
    const port = Number(raw.port || 587)
    return {
      host: asString(raw.host),
      port: Number.isFinite(port) ? Math.min(65535, Math.max(1, Math.floor(port))) : 587,
      secure: raw.secure === true,
      user: asString(raw.user),
      password: asString(raw.password),
      from: asString(raw.from),
      to: asString(raw.to),
      rejectUnauthorized: raw.rejectUnauthorized !== false,
      events: normalizeEvents(raw.events),
      ...templateFields(raw)
    }
  }
  if (type === 'discord') {
    return {
      url: validateHttpUrl(raw.url, 'Discord Webhook 地址'),
      events: normalizeEvents(raw.events),
      ...templateFields(raw)
    }
  }
  if (type === 'matrix') {
    return {
      homeserverUrl: validateHttpUrl(raw.homeserverUrl, 'Matrix Homeserver 地址'),
      roomId: asString(raw.roomId),
      accessToken: asString(raw.accessToken),
      events: normalizeEvents(raw.events),
      ...templateFields(raw)
    }
  }
  if (type === 'wecom') {
    return {
      url: validateHttpUrl(raw.url, '企业微信 Webhook 地址'),
      events: normalizeEvents(raw.events),
      ...templateFields(raw)
    }
  }
  if (type === 'webhook') {
    const method = ['POST', 'PUT', 'PATCH'].includes(String(raw.method || 'POST').toUpperCase())
      ? String(raw.method || 'POST').toUpperCase()
      : 'POST'
    return {
      url: validateHttpUrl(raw.url, 'Webhook 地址'),
      method,
      headers: parseHeaders(raw.headers),
      secret: asString(raw.secret),
      proxyUrl: validateHttpUrl(raw.proxyUrl, 'Webhook 代理地址'),
      events: normalizeEvents(raw.events),
      ...templateFields(raw)
    }
  }
  return {
    url: validateHttpUrl(raw.url, 'ntfy 地址') || 'https://ntfy.sh',
    topic: asString(raw.topic),
    token: asString(raw.token),
    priority: Math.min(5, Math.max(1, Number(raw.priority) || 3)),
    proxyUrl: validateHttpUrl(raw.proxyUrl, 'ntfy 代理地址'),
    events: normalizeEvents(raw.events),
    ...templateFields(raw)
  }
}

function encryptConfig(type: NotificationChannelType, config: Record<string, any>): Record<string, any> {
  const result = { ...config }
  for (const field of SECRET_FIELDS[type] || []) {
    const value = result[field]
    if (field === 'headers' && value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0) {
      result[field] = encryptSecret(JSON.stringify(value))
    } else if (typeof value === 'string' && value && !isEncryptedSecret(value)) {
      result[field] = encryptSecret(value)
    }
  }
  return result
}

function decryptConfig(type: NotificationChannelType, config: Record<string, any>): Record<string, any> {
  const result = { ...config }
  for (const field of SECRET_FIELDS[type] || []) {
    if (typeof result[field] === 'string' && isEncryptedSecret(result[field])) {
      try {
        const plain = decryptSecret(result[field])
        result[field] = field === 'headers' ? JSON.parse(plain) : plain
      } catch {
        result[field] = field === 'headers' ? {} : ''
      }
    }
  }
  return result
}

export function maskChannelConfig(type: NotificationChannelType, config: Record<string, any>): Record<string, any> & { secretsSet: Record<string, boolean> } {
  const masked = { ...config }
  const secretsSet: Record<string, boolean> = {}
  for (const field of SECRET_FIELDS[type] || []) {
    const value = config[field]
    const hasValue = field === 'headers'
      ? Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0)
      : (Array.isArray(value) ? Object.keys(value).length > 0 : Boolean(value))
    secretsSet[field] = hasValue
    masked[field] = field === 'headers' ? (hasValue ? '{}' : '') : ''
  }
  return { ...masked, secretsSet }
}

function mergeSecrets(type: NotificationChannelType, incoming: Record<string, any>, existing: Record<string, any>) {
  const result = { ...incoming }
  for (const field of SECRET_FIELDS[type] || []) {
    const value = incoming[field]
    const isBlank = field === 'headers'
      ? (!value || (typeof value === 'object' && Object.keys(value).length === 0))
      : !asString(value) || asString(value).includes('****')
    if (isBlank && existing[field]) result[field] = existing[field]
  }
  return result
}

export async function sendChannel(channel: NotificationChannel, payload: NotificationPayload) {
  const config = decryptConfig(channel.type, channel.config)
  return dispatchChannel(channel.type, config, payload)
}

function rowToChannel(row: any): NotificationChannel {
  return {
    id: Number(row.id),
    type: String(row.type) as NotificationChannelType,
    name: String(row.name),
    config: JSON.parse(row.config_json || '{}'),
    enabled: Number(row.enabled) === 1,
    createdAt: toUtcIsoString(row.created_at),
    updatedAt: toUtcIsoString(row.updated_at)
  }
}

function eventAllowed(channel: NotificationChannel, event: NotificationEvent) {
  if (event === 'test') return true
  const events = Array.isArray(channel.config.events) ? channel.config.events : NOTIFICATION_EVENTS
  return events.includes(event)
}

let notificationQueueProcessing = false

async function processNotificationQueue(limit = 10) {
  if (notificationQueueProcessing) return
  notificationQueueProcessing = true
  try {
    const db = useDb()
    const candidates = db.prepare(`
      SELECT id FROM notification_deliveries
      WHERE status = 'pending' AND next_run_at <= datetime('now')
      ORDER BY created_at ASC
      LIMIT ?
    `).all(limit) as Array<{ id: number }>

    for (const candidate of candidates) {
      const claimed = db.prepare("UPDATE notification_deliveries SET status='processing', updated_at=datetime('now') WHERE id = ? AND status='pending'").run(candidate.id)
      if (claimed.changes === 0) continue
      const row = db.prepare(`
        SELECT d.*, c.type, c.name, c.config_json, c.enabled
        FROM notification_deliveries d
        LEFT JOIN notification_channels c ON c.id = d.channel_id
        WHERE d.id = ?
      `).get(candidate.id) as any
      if (!row) {
        db.prepare("UPDATE notification_deliveries SET status='failed', last_error='渠道记录不存在', updated_at=datetime('now') WHERE id = ?").run(candidate.id)
        continue
      }
      const channel: NotificationChannel = {
        id: Number(row.channel_id),
        type: String(row.type) as NotificationChannelType,
        name: String(row.name || '已删除渠道'),
        config: JSON.parse(row.config_json || '{}'),
        enabled: Number(row.enabled) === 1
      }
      if (!channel.enabled) {
        db.prepare("UPDATE notification_deliveries SET status='skipped', last_error='渠道已停用', updated_at=datetime('now') WHERE id = ?").run(row.id)
        continue
      }
      try {
        let payload: any = null
        try { payload = JSON.parse(String(row.payload_json || '{}')) } catch { payload = null }
        await sendChannel(channel, {
          event: row.event,
          title: row.title,
          body: row.body,
          payload: channel.type === 'webhook' ? payload : undefined,
          format: row.format
        })
        db.prepare("UPDATE notification_deliveries SET status='sent', attempts=attempts + 1, last_error=NULL, updated_at=datetime('now') WHERE id = ?").run(row.id)
      } catch (e: any) {
        const attempts = Number(row.attempts || 0) + 1
        const maxAttempts = Number(row.max_attempts || 3)
        const message = String(e?.message || e)
        if (attempts < maxAttempts) {
          db.prepare(`
            UPDATE notification_deliveries
            SET status='pending', attempts=?, last_error=?, next_run_at=datetime('now', ?), updated_at=datetime('now')
            WHERE id = ?
          `).run(attempts, message, `+${Math.min(600, 30 * attempts)} seconds`, row.id)
        } else {
          db.prepare("UPDATE notification_deliveries SET status='failed', attempts=?, last_error=?, updated_at=datetime('now') WHERE id = ?")
            .run(attempts, message, row.id)
        }
      }
    }
  } catch (e) {
    logger.error({ err: e }, 'notification queue processing failed')
  } finally {
    notificationQueueProcessing = false
  }
}

export const NotificationService = {
  async listChannels(masked = true) {
    const rows = useDb().prepare('SELECT * FROM notification_channels ORDER BY id ASC').all() as any[]
    return rows.map(row => {
      const channel = rowToChannel(row)
      return { ...channel, config: masked ? maskChannelConfig(channel.type, channel.config) : channel.config }
    })
  },

  getChannel(id: number): NotificationChannel | null {
    const row = useDb().prepare('SELECT * FROM notification_channels WHERE id = ?').get(id) as any
    return row ? rowToChannel(row) : null
  },

  upsertChannel(input: { id?: number, type: NotificationChannelType, name: string, config: unknown, enabled?: boolean }) {
    const db = useDb()
    const existing = input.id ? this.getChannel(Number(input.id)) : null
    const clean = sanitizeChannelConfig(input.type, input.config)
    const merged = mergeSecrets(input.type, clean, existing?.config || {})
    const encrypted = encryptConfig(input.type, merged)
    const name = asString(input.name) || `${input.type} 通知`
    const enabled = input.enabled !== false ? 1 : 0
    if (existing) {
      db.prepare('UPDATE notification_channels SET type = ?, name = ?, config_json = ?, enabled = ?, updated_at = datetime(\'now\') WHERE id = ?')
        .run(input.type, name, JSON.stringify(encrypted), enabled, existing.id)
      return this.getChannel(existing.id)
    }
    const info = db.prepare('INSERT INTO notification_channels (type, name, config_json, enabled) VALUES (?, ?, ?, ?)')
      .run(input.type, name, JSON.stringify(encrypted), enabled)
    return this.getChannel(Number(info.lastInsertRowid))
  },

  deleteChannel(id: number) {
    return useDb().prepare('DELETE FROM notification_channels WHERE id = ?').run(id).changes > 0
  },

  async enqueue(event: NotificationEvent, title: string, body: string, options: { channelIds?: number[], dedupeKey?: string, context?: Record<string, any> } = {}) {
    if (event !== 'test') {
      const config = await ConfigService.getConfig()
      if (config.notificationEnabled === false) return 0
    }
    const db = useDb()
    const rows = db.prepare('SELECT * FROM notification_channels WHERE enabled = 1 ORDER BY id ASC').all() as any[]
    const allowedIds = Array.isArray(options.channelIds) && options.channelIds.length
      ? new Set(options.channelIds.map(Number))
      : null
    const context = {
      event,
      eventLabel: EVENT_LABELS[event] || event,
      timestamp: new Date().toISOString(),
      title,
      body,
      ...(options.context || {})
    }
    let queued = 0
    for (const row of rows) {
      const channel = rowToChannel(row)
      if (allowedIds && !allowedIds.has(channel.id)) continue
      if (!eventAllowed(channel, event)) continue
      const dedupeKey = options.dedupeKey
        ? `${options.dedupeKey}:${channel.id}`
        : `${event}:${randomUUID()}:${channel.id}`
      const renderedTitle = renderNotificationTemplate(String(channel.config.titleTemplate || ''), context, title)
      const renderedBody = renderNotificationTemplate(String(channel.config.bodyTemplate || ''), context, body)
      let payload: any = context
      if (channel.type === 'webhook') {
        const fallbackPayload = { event, title: renderedTitle, body: renderedBody, timestamp: context.timestamp, payload: context }
        try {
          payload = String(channel.config.webhookPayloadTemplate || '').trim()
            ? renderNotificationJsonTemplate(String(channel.config.webhookPayloadTemplate), context)
            : fallbackPayload
        } catch {
          payload = fallbackPayload
        }
      }
      const info = db.prepare(`
        INSERT OR IGNORE INTO notification_deliveries (channel_id, event, title, body, payload_json, title_template, body_template, format, dedupe_key)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        channel.id,
        event,
        renderedTitle,
        renderedBody,
        JSON.stringify(payload),
        String(channel.config.titleTemplate || ''),
        String(channel.config.bodyTemplate || ''),
        String(channel.config.format || 'text'),
        dedupeKey
      )
      if (info.changes > 0) queued++
    }
    if (queued > 0) void this.processQueue()
    return queued
  },

  async notifyTaskEvent(taskId: string, event: NotificationEvent) {
    const db = useDb()
    const task = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId) as any
    if (!task) return 0
    const config = await ConfigService.getConfig()
    if (config.notificationEnabled === false) return 0

    const fileName = String(task.file_path || '').split('/').pop() || task.file_path
    const outputMode = asString(task.output_mode) || 'translated'
    const subtitleFormat = asString(task.subtitle_format) || 'srt'
    const bilingualLayout = asString(task.bilingual_layout) || 'translated_first'
    const sourceType = asString(task.source_type) || 'auto'
    const stylePreset = asString(task.style_preset) || 'default'
    const styleName = [...STYLE_PRESETS, ...(Array.isArray(config.customStylePresets) ? config.customStylePresets : [])]
      .find(preset => preset.id === stylePreset)?.name || stylePreset

    const outputParts = [
      labelOf(OUTPUT_MODE_LABELS, outputMode),
      labelOf(SUBTITLE_FORMAT_LABELS, subtitleFormat)
    ]
    if (outputMode === 'bilingual') outputParts.push(labelOf(BILINGUAL_LAYOUT_LABELS, bilingualLayout))

    const lines = [
      `📄 文件：${fileName}`,
      `📌 状态：${TASK_EVENT_STATUS[event] || EVENT_LABELS[event] || event}`,
      `🎯 输出：${outputParts.join(' · ')}`,
      `📚 字幕来源：${labelOf(SOURCE_TYPE_LABELS, sourceType)}`,
      `🌐 目标语言：${outputMode === 'original' ? '不翻译（仅导出原字幕）' : labelOf(TARGET_LANGUAGE_LABELS, task.target_lang)}`,
      `🤖 模型：${asString(task.model) || '默认模型'}`
    ]
    if (stylePreset !== 'default') lines.push(`翻译风格：${styleName}`)
    lines.push(`📥 任务来源：${task.origin === 'automation' ? '自动监控' : '手动创建'}`)
    const elapsed = formatElapsed(task.created_at, task.updated_at)
    if (elapsed) lines.push(`⏱️ 耗时：${elapsed}`)
    if (task.output_path) lines.push(`💾 输出文件：${task.output_path}`)
    if (task.error) lines.push(`❗ 错误：${task.error}`)
    let body = lines.join('\n')

    const title = TASK_EVENT_TITLES[event] || `🔔 ${EVENT_LABELS[event] || event}`

    if (event === 'low_confidence') {
      const threshold = Number(config.notificationLowConfidenceThreshold ?? 0.6)
      const row = db.prepare(`
        SELECT COUNT(*) AS count FROM task_review_entries
        WHERE task_id = ? AND asr_confidence IS NOT NULL AND asr_confidence < ?
      `).get(taskId, threshold) as { count?: number } | undefined
      const count = Number(row?.count || 0)
      if (count <= 0) return 0
      body += `\n⚠️ 低置信度片段：${count} 条（阈值 ${Math.round(threshold * 100)}%）`
    }

    let channelIds: number[] = []
    if (task.watch_event_id) {
      const folder = db.prepare(`
        SELECT wf.output_policy_json
        FROM watch_events we JOIN watch_folders wf ON wf.id = we.folder_id
        WHERE we.id = ?
      `).get(task.watch_event_id) as { output_policy_json?: string } | undefined
      if (folder?.output_policy_json) {
        try {
          const policy = JSON.parse(folder.output_policy_json)
          if (Array.isArray(policy.notifyChannelIds) && policy.notifyChannelIds.length) {
            channelIds = policy.notifyChannelIds.map(Number)
          }
        } catch { /* ignore malformed policy */ }
      }
    }

    const context = {
      task: {
        id: task.task_id,
        fileName,
        filePath: task.file_path,
        status: task.status,
        statusLabel: TASK_EVENT_STATUS[event] || String(task.status || ''),
        progress: Number(task.progress || 0),
        model: asString(task.model),
        targetLanguage: labelOf(TARGET_LANGUAGE_LABELS, task.target_lang),
        outputMode: labelOf(OUTPUT_MODE_LABELS, outputMode),
        sourceType: labelOf(SOURCE_TYPE_LABELS, sourceType),
        outputPath: task.output_path || '',
        error: task.error || '',
        elapsed,
        origin: task.origin === 'automation' ? '自动监控' : '手动创建'
      },
      batch: null,
      watch: null,
      url: String(process.env.SUBX_PUBLIC_URL || process.env.SUBX_BASE_URL || '')
    }

    return this.enqueue(event, title, body, {
      channelIds,
      dedupeKey: `${event}:${taskId}`,
      context
    })
  },

  async notifyBatchEvent(batch: any, event: NotificationEvent) {
    const titleMap: Record<string, string> = {
      batch_created: '📦 批次已创建',
      batch_started: '▶️ 批次开始执行',
      batch_paused: '⏸️ 批次已暂停',
      batch_completed: '🎉 批次完成',
      batch_failed: '❌ 批次失败'
    }
    const body = [
      `📦 批次：${batch.name || batch.id}`,
      `📌 状态：${EVENT_LABELS[event] || event}`,
      `📊 进度：${Number(batch.completedCount || 0)}/${Number(batch.taskCount || 0)}`,
      `❗ 失败：${Number(batch.failedCount || 0)}`
    ].join('\n')
    return this.enqueue(event, titleMap[event] || EVENT_LABELS[event] || event, body, {
      dedupeKey: `${event}:${batch.id}:${Number(batch.completedCount || 0)}:${Number(batch.failedCount || 0)}:${String(batch.status || '')}`,
      context: {
        batch: {
          id: batch.id,
          name: batch.name || '',
          status: batch.status || '',
          taskCount: Number(batch.taskCount || 0),
          completedCount: Number(batch.completedCount || 0),
          failedCount: Number(batch.failedCount || 0)
        }
      }
    })
  },

  async notifyGlossaryEvent(event: NotificationEvent, context: Record<string, any>) {
    const title = event === 'glossary_imported' ? '📖 SubX 术语库导入完成' : '📝 SubX 术语库已更新'
    const glossary = context.glossary || {}
    const body = [
      `📚 作用域：${glossary.scopeType === 'series' ? `系列 ${glossary.scopeKey || ''}` : '全局'}`,
      `📊 总计：${glossary.total || 0}`,
      `➕ 新增：${glossary.inserted || 0}`,
      `♻️ 更新：${glossary.updated || 0}`,
      `⏭️ 跳过：${glossary.skipped || 0}`
    ].join('\n')
    return this.enqueue(event, title, body, {
      dedupeKey: `${event}:${Date.now()}`,
      context
    })
  },

  async notifyWatchError(folderId: number, folderName: string, path: string, error: string) {
    const bucket = Math.floor(Date.now() / 5 / 60 / 1000)
    return this.enqueue('watch_error', '⚠️ SubX 监控目录异常', `📁 目录：${folderName}\n📍 路径：${path}\n❗ 错误：${error}`, {
      dedupeKey: `watch_error:${folderId}:${bucket}`,
      context: { watch: { folderName, path, error } }
    })
  },

  async notifyBackfillDone(folderId: number, folderName: string, queued: number, scanned: number) {
    const bucket = Math.floor(Date.now() / 5 / 60 / 1000)
    const digest = createHash('sha256').update(`${folderId}:${queued}:${scanned}`).digest('hex').slice(0, 16)
    return this.enqueue('backfill_done', '📚 SubX 历史回填已入队', `📂 目录：${folderName}\n🔍 扫描：${scanned} 个视频\n➕ 加入队列：${queued} 个`, {
      dedupeKey: `backfill_done:${folderId}:${bucket}:${digest}`,
      context: { watch: { folderName, path: '', error: '', scanned, queued } }
    })
  },

  recoverStuck(olderThanSeconds = 300) {
    try {
      return useDb().prepare(`
        UPDATE notification_deliveries
        SET status='pending', next_run_at=datetime('now'), last_error='服务重启恢复', updated_at=datetime('now')
        WHERE status='processing' AND updated_at < datetime('now', ?)
      `).run(`-${Math.max(60, Number(olderThanSeconds) || 300)} seconds`).changes
    } catch {
      return 0
    }
  },

  async sendTest(channelId: number) {
    const db = useDb()
    const channel = this.getChannel(channelId)
    if (!channel) throw new Error('通知渠道不存在')
    const dedupeKey = `test:${channelId}:${randomUUID()}`
    const payload: NotificationPayload = {
      event: 'test',
      title: '🔔 SubX 测试通知',
      body: `🔔 这是一条来自 SubX 的测试通知。\n🕒 时间：${formatDateTime(new Date())}\n📡 渠道：${channel.name}`
    }
    const info = db.prepare(`
      INSERT INTO notification_deliveries (channel_id, event, title, body, status, attempts, dedupe_key)
      VALUES (?, 'test', ?, ?, 'processing', 1, ?)
    `).run(channelId, payload.title, payload.body, dedupeKey)
    try {
      await sendChannel(channel, payload)
      db.prepare("UPDATE notification_deliveries SET status='sent', updated_at=datetime('now') WHERE id = ?").run(info.lastInsertRowid)
      return { ok: true }
    } catch (e: any) {
      const message = String(e?.message || e)
      db.prepare("UPDATE notification_deliveries SET status='failed', last_error=?, updated_at=datetime('now') WHERE id = ?").run(message, info.lastInsertRowid)
      return { ok: false, error: message }
    }
  },

  processQueue: processNotificationQueue
}
