import Database from 'better-sqlite3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { maskChannelConfig, NotificationService, sanitizeChannelConfig, sendChannel } from '../notifications'
import { ConfigService } from '../config'
import { testNotificationProxy } from '../notificationTransport'

const undiciFetchMock = vi.hoisted(() => vi.fn())
const dbHolder = vi.hoisted(() => ({ db: null as any }))

vi.mock('../db', () => ({ useDb: () => dbHolder.db }))

vi.mock('undici', async (importOriginal) => {
  const actual = await importOriginal<typeof import('undici')>()
  return { ...actual, fetch: undiciFetchMock }
})

function mockFetch(impl: (...args: any[]) => any = async () => ({ ok: true, text: async () => '' })) {
  const fn = vi.fn(impl)
  undiciFetchMock.mockImplementation(fn)
  return fn
}

afterEach(() => {
  undiciFetchMock.mockReset()
})

describe('notification channels', () => {
  it('sanitizes webhook config and defaults events', () => {
    const config = sanitizeChannelConfig('webhook', {
      url: 'https://example.com/hook',
      method: 'patch',
      headers: { Authorization: 'Bearer demo' }
    })
    expect(config.url).toBe('https://example.com/hook')
    expect(config.method).toBe('PATCH')
    expect(config.headers).toEqual({ Authorization: 'Bearer demo' })
    expect(config.events).toContain('task_done')
  })

  it('keeps an explicitly empty event selection', () => {
    expect(sanitizeChannelConfig('webhook', {
      url: 'https://example.com/hook',
      events: []
    }).events).toEqual([])
  })

  it('clamps SMTP port and rejects invalid URLs', () => {
    expect(sanitizeChannelConfig('smtp', { host: 'smtp.example.com', port: 99999 }).port).toBe(65535)
    expect(() => sanitizeChannelConfig('webhook', { url: 'ftp://example.com' })).toThrow('http/https')
  })

  it('masks secrets while exposing whether they are set', () => {
    const masked = maskChannelConfig('telegram', {
      botToken: 'secret-token',
      chatId: '123',
      events: ['task_done']
    })
    expect(masked.botToken).toBe('')
    expect(masked.chatId).toBe('123')
    expect(masked.secretsSet.botToken).toBe(true)
  })

  it('sends Telegram messages through fetch', async () => {
    const fetchMock = mockFetch()
    await sendChannel({
      id: 1,
      type: 'telegram',
      name: 'Telegram',
      enabled: true,
      config: { botToken: 'token', chatId: '42', events: ['task_done'] }
    }, { event: 'task_done', title: '完成', body: '文件已完成' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as any
    expect(url).toContain('api.telegram.org/bottoken/sendMessage')
    expect(JSON.parse(init.body).chat_id).toBe('42')
  })

  it('reports proxy connection causes instead of only fetch failed', async () => {
    undiciFetchMock.mockImplementation(async () => {
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    })
    await expect(sendChannel({
      id: 7,
      type: 'telegram',
      name: 'Telegram',
      enabled: true,
      config: { botToken: 'token', chatId: '42', proxyUrl: 'http://127.0.0.1:7890', events: ['task_done'] }
    }, { event: 'task_done', title: '完成', body: '文件已完成' })).rejects.toThrow('ECONNREFUSED')
  })

  it('falls back to HTTPS_PROXY when the channel proxy is empty', async () => {
    process.env.HTTPS_PROXY = 'http://192.0.2.1:7890'
    try {
      const fetchMock = mockFetch(async () => ({ ok: true, status: 200, text: async () => '' }))
      const result = await testNotificationProxy('')
      expect(result.proxy).toBe('http://192.0.2.1:7890')
      expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.telegram.org')
    } finally {
      delete process.env.HTTPS_PROXY
    }
  })

  it('honors NO_PROXY for environment proxies', async () => {
    process.env.HTTPS_PROXY = 'http://192.0.2.1:7890'
    process.env.NO_PROXY = 'api.telegram.org'
    try {
      const fetchMock = mockFetch(async () => ({ ok: true, status: 200, text: async () => '' }))
      const result = await testNotificationProxy('')
      expect(result.proxy).toBe('')
      expect(fetchMock.mock.calls[0]?.[1]?.dispatcher).toBeUndefined()
    } finally {
      delete process.env.HTTPS_PROXY
      delete process.env.NO_PROXY
    }
  })

  it('tests proxy connectivity through Telegram endpoint', async () => {
    const fetchMock = mockFetch(async () => ({ ok: true, status: 200, text: async () => '' }))
    const result = await testNotificationProxy('http://127.0.0.1:7890')
    expect(result.ok).toBe(true)
    expect(result.proxy).toBe('http://127.0.0.1:7890')
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.telegram.org')
  })


  it('reschedules failed deliveries and marks exhausted deliveries failed', async () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE notification_channels (
        id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, name TEXT NOT NULL,
        config_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE notification_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, event TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}', title_template TEXT NOT NULL DEFAULT '', body_template TEXT NOT NULL DEFAULT '', format TEXT NOT NULL DEFAULT 'text',
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL DEFAULT (datetime('now')), last_error TEXT,
        dedupe_key TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    dbHolder.db = db
    try {
      const channelId = Number(db.prepare("INSERT INTO notification_channels (type, name, config_json) VALUES ('webhook', 'Retry', ?)").run(JSON.stringify({ url: 'http://127.0.0.1/hook', method: 'POST', events: ['task_done'] })).lastInsertRowid)
      const retryId = Number(db.prepare("INSERT INTO notification_deliveries (channel_id, event, title, body, status, attempts, max_attempts, next_run_at) VALUES (?, 'task_done', 't', 'b', 'pending', 0, 3, datetime('now', '-1 seconds'))").run(channelId).lastInsertRowid)
      const exhaustedId = Number(db.prepare("INSERT INTO notification_deliveries (channel_id, event, title, body, status, attempts, max_attempts, next_run_at) VALUES (?, 'task_done', 't', 'b', 'pending', 2, 3, datetime('now', '-1 seconds'))").run(channelId).lastInsertRowid)
      mockFetch(async () => ({ ok: false, status: 500, text: async () => 'server error' }))

      await NotificationService.processQueue()

      const retry = db.prepare('SELECT status, attempts, last_error FROM notification_deliveries WHERE id = ?').get(retryId) as any
      expect(retry.status).toBe('pending')
      expect(retry.attempts).toBe(1)
      expect(String(retry.last_error)).toContain('Webhook 发送失败')

      const exhausted = db.prepare('SELECT status, attempts, last_error FROM notification_deliveries WHERE id = ?').get(exhaustedId) as any
      expect(exhausted.status).toBe('failed')
      expect(exhausted.attempts).toBe(3)
      expect(String(exhausted.last_error)).toContain('Webhook 发送失败')
    } finally {
      db.close()
      dbHolder.db = null
    }
  })

  it('recovers deliveries stuck in processing', () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE notification_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, event TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}', title_template TEXT NOT NULL DEFAULT '', body_template TEXT NOT NULL DEFAULT '', format TEXT NOT NULL DEFAULT 'text',
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL DEFAULT (datetime('now')), last_error TEXT,
        dedupe_key TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    dbHolder.db = db
    try {
      const staleId = Number(db.prepare("INSERT INTO notification_deliveries (channel_id, event, title, body, status, updated_at) VALUES (1, 'task_done', 't', 'b', 'processing', datetime('now', '-10 minutes'))").run().lastInsertRowid)
      const freshId = Number(db.prepare("INSERT INTO notification_deliveries (channel_id, event, title, body, status, updated_at) VALUES (1, 'task_done', 't', 'b', 'processing', datetime('now'))").run().lastInsertRowid)

      expect(NotificationService.recoverStuck(300)).toBe(1)
      expect((db.prepare('SELECT status, last_error FROM notification_deliveries WHERE id = ?').get(staleId) as any).status).toBe('pending')
      expect((db.prepare('SELECT status FROM notification_deliveries WHERE id = ?').get(freshId) as any).status).toBe('processing')
    } finally {
      db.close()
      dbHolder.db = null
    }
  })

  it('skips deliveries for disabled channels', async () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE notification_channels (
        id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, name TEXT NOT NULL,
        config_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE notification_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, event TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}', title_template TEXT NOT NULL DEFAULT '', body_template TEXT NOT NULL DEFAULT '', format TEXT NOT NULL DEFAULT 'text',
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL DEFAULT (datetime('now')), last_error TEXT,
        dedupe_key TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    dbHolder.db = db
    try {
      const channelId = Number(db.prepare("INSERT INTO notification_channels (type, name, enabled) VALUES ('webhook', 'Disabled', 0)").run().lastInsertRowid)
      const deliveryId = Number(db.prepare("INSERT INTO notification_deliveries (channel_id, event, title, body, status, next_run_at) VALUES (?, 'task_done', 't', 'b', 'pending', datetime('now', '-1 seconds'))").run(channelId).lastInsertRowid)

      await NotificationService.processQueue()

      expect((db.prepare('SELECT status, last_error FROM notification_deliveries WHERE id = ?').get(deliveryId) as any)).toMatchObject({ status: 'skipped', last_error: '渠道已停用' })
    } finally {
      db.close()
      dbHolder.db = null
    }
  })

  it('filters events and deduplicates deliveries', async () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
      CREATE TABLE notification_channels (
        id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, name TEXT NOT NULL,
        config_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE notification_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, event TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}', title_template TEXT NOT NULL DEFAULT '', body_template TEXT NOT NULL DEFAULT '', format TEXT NOT NULL DEFAULT 'text',
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL DEFAULT (datetime('now')), last_error TEXT,
        dedupe_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    dbHolder.db = db
    const processQueue = vi.spyOn(NotificationService, 'processQueue').mockResolvedValue(undefined as any)
    try {
      db.prepare("INSERT INTO config (key, value) VALUES ('notificationEnabled', 'true')").run()
      db.prepare("INSERT INTO notification_channels (type, name, config_json) VALUES ('webhook', 'Errors', ?)").run(JSON.stringify({ url: 'http://127.0.0.1/hook', method: 'POST', events: ['task_error'] }))

      expect(await NotificationService.enqueue('task_done', 'Done', 'body')).toBe(0)
      expect(await NotificationService.enqueue('task_error', 'Error', 'body', { dedupeKey: 'event-1' })).toBe(1)
      expect(await NotificationService.enqueue('task_error', 'Error', 'body', { dedupeKey: 'event-1' })).toBe(0)
    } finally {
      processQueue.mockRestore()
      db.close()
      dbHolder.db = null
    }
  })

  it('builds emoji-rich task notification titles and bodies', async () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE tasks (
        task_id TEXT PRIMARY KEY, file_path TEXT, status TEXT, output_mode TEXT, subtitle_format TEXT,
        bilingual_layout TEXT, source_type TEXT, style_preset TEXT, target_lang TEXT, model TEXT,
        origin TEXT, created_at TEXT, updated_at TEXT, output_path TEXT, error TEXT,
        watch_event_id INTEGER, progress INTEGER
      );
      CREATE TABLE task_review_entries (task_id TEXT, asr_confidence REAL);
      CREATE TABLE notification_channels (
        id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, name TEXT NOT NULL,
        config_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE notification_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, event TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}', title_template TEXT NOT NULL DEFAULT '', body_template TEXT NOT NULL DEFAULT '', format TEXT NOT NULL DEFAULT 'text',
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL DEFAULT (datetime('now')), last_error TEXT,
        dedupe_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    dbHolder.db = db
    const processQueue = vi.spyOn(NotificationService, 'processQueue').mockResolvedValue(undefined as any)
    const getConfig = vi.spyOn(ConfigService, 'getConfig').mockResolvedValue({
      notificationEnabled: true,
      notificationLowConfidenceThreshold: 0.6,
      customStylePresets: []
    } as any)
    try {
      db.prepare("INSERT INTO notification_channels (type, name, config_json) VALUES ('webhook', 'Tasks', ?)")
        .run(JSON.stringify({ url: 'http://127.0.0.1/hook', method: 'POST' }))
      db.prepare(`
        INSERT INTO tasks (
          task_id, file_path, status, output_mode, subtitle_format, bilingual_layout, source_type,
          style_preset, target_lang, model, origin, created_at, updated_at, output_path, error,
          watch_event_id, progress
        ) VALUES (?, ?, 'done', 'bilingual', 'srt', 'translated_first', 'asr', 'default', 'zh-CN',
          'deepseek-chat', 'automation', '2026-11-18 04:30:00', '2026-11-18 04:33:12',
          'Shows/Demo Show/Demo.Show.S01E01.zh-CN.srt', NULL, NULL, 100)
      `).run('task-1', 'Shows/Demo Show/Demo.mkv')
      db.prepare("INSERT INTO task_review_entries (task_id, asr_confidence) VALUES ('task-1', 0.2), ('task-1', 0.55), ('task-1', 0.9)").run()

      const cases = [
        ['task_queued', '⏳ SubX 任务已入队', '已入队'],
        ['task_started', '🚀 SubX 任务开始', '处理中'],
        ['task_retrying', '🔁 SubX 任务自动重试', '等待自动重试'],
        ['task_done', '✅ SubX 任务完成', '已完成'],
        ['task_cancelled', '⏹️ SubX 任务已取消', '已取消'],
        ['task_review_required', '📝 SubX 字幕待核对', '待人工核对'],
        ['low_confidence', '⚠️ SubX 低置信度字幕待核对', '待人工核对']
      ] as const

      for (const [event, title, status] of cases) {
        expect(await NotificationService.notifyTaskEvent('task-1', event)).toBe(1)
        const row = db.prepare('SELECT title, body FROM notification_deliveries WHERE event = ?').get(event) as any
        expect(row.title).toBe(title)
        expect(row.body).toContain('📄 文件：Demo.mkv')
        expect(row.body).toContain(`📌 状态：${status}`)
        expect(row.body).toContain('🎯 输出：双语 · SRT · 译文在上')
        expect(row.body).toContain('📚 字幕来源：语音识别')
        expect(row.body).toContain('🌐 目标语言：简体中文')
        expect(row.body).toContain('🤖 模型：deepseek-chat')
        expect(row.body).toContain('📥 任务来源：自动监控')
        expect(row.body).toContain('⏱️ 耗时：3 分 12 秒')
        expect(row.body).toContain('💾 输出文件：Shows/Demo Show/Demo.Show.S01E01.zh-CN.srt')
      }

      const low = db.prepare("SELECT body FROM notification_deliveries WHERE event = 'low_confidence'").get() as any
      expect(low.body).toContain('⚠️ 低置信度片段：2 条（阈值 60%）')

      db.prepare("UPDATE tasks SET error = '鉴权失败：API Key 无效' WHERE task_id = 'task-1'").run()
      expect(await NotificationService.notifyTaskEvent('task-1', 'task_error')).toBe(1)
      const errorRow = db.prepare("SELECT title, body FROM notification_deliveries WHERE event = 'task_error'").get() as any
      expect(errorRow.title).toBe('❌ SubX 任务失败')
      expect(errorRow.body).toContain('❗ 错误：鉴权失败：API Key 无效')
    } finally {
      getConfig.mockRestore()
      processQueue.mockRestore()
      db.close()
      dbHolder.db = null
    }
  })

  it('creates deduplicated watch error notifications', async () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
      CREATE TABLE notification_channels (
        id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, name TEXT NOT NULL,
        config_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE notification_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, event TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}', title_template TEXT NOT NULL DEFAULT '', body_template TEXT NOT NULL DEFAULT '', format TEXT NOT NULL DEFAULT 'text',
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL DEFAULT (datetime('now')), last_error TEXT,
        dedupe_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    dbHolder.db = db
    const processQueue = vi.spyOn(NotificationService, 'processQueue').mockResolvedValue(undefined as any)
    try {
      db.prepare("INSERT INTO config (key, value) VALUES ('notificationEnabled', 'true')").run()
      db.prepare("INSERT INTO notification_channels (type, name, config_json) VALUES ('webhook', 'Watch', ?)").run(JSON.stringify({ url: 'http://127.0.0.1/hook', method: 'POST', events: ['watch_error'] }))

      expect(await NotificationService.notifyWatchError(7, 'Movies', '/media/Movies', 'permission denied')).toBe(1)
      expect(await NotificationService.notifyWatchError(7, 'Movies', '/media/Movies', 'permission denied')).toBe(0)
      const row = db.prepare('SELECT event, status, title, body FROM notification_deliveries').get() as any
      expect(row.event).toBe('watch_error')
      expect(row.status).toBe('pending')
      expect(row.title).toBe('⚠️ SubX 监控目录异常')
      expect(row.body).toContain('📁 目录：Movies')
      expect(row.body).toContain('📍 路径：/media/Movies')
      expect(row.body).toContain('❗ 错误：permission denied')
    } finally {
      processQueue.mockRestore()
      db.close()
      dbHolder.db = null
    }
  })

  it('builds emoji-rich batch, glossary, backfill and test notifications', async () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
      CREATE TABLE notification_channels (
        id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, name TEXT NOT NULL,
        config_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE notification_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, event TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}', title_template TEXT NOT NULL DEFAULT '', body_template TEXT NOT NULL DEFAULT '', format TEXT NOT NULL DEFAULT 'text',
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL DEFAULT (datetime('now')), last_error TEXT,
        dedupe_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    dbHolder.db = db
    const processQueue = vi.spyOn(NotificationService, 'processQueue').mockResolvedValue(undefined as any)
    mockFetch()
    try {
      db.prepare("INSERT INTO config (key, value) VALUES ('notificationEnabled', 'true')").run()
      const channelId = Number(db.prepare("INSERT INTO notification_channels (type, name, config_json) VALUES ('webhook', 'All', ?)")
        .run(JSON.stringify({ url: 'http://127.0.0.1/hook', method: 'POST' })).lastInsertRowid)

      expect(await NotificationService.notifyBatchEvent({
        id: 'batch-1',
        name: '秋季新番',
        status: 'completed',
        taskCount: 12,
        completedCount: 12,
        failedCount: 0
      }, 'batch_completed')).toBe(1)
      expect(await NotificationService.notifyGlossaryEvent('glossary_imported', {
        glossary: { scopeType: 'series', scopeKey: 'demo-show', total: 120, inserted: 30, updated: 8, skipped: 82 }
      })).toBe(1)
      expect(await NotificationService.notifyBackfillDone(7, 'Movies', 5, 20)).toBe(1)
      expect((await NotificationService.sendTest(channelId)).ok).toBe(true)

      const batch = db.prepare("SELECT title, body FROM notification_deliveries WHERE event = 'batch_completed'").get() as any
      expect(batch.title).toBe('🎉 批次完成')
      expect(batch.body).toContain('📦 批次：秋季新番')
      expect(batch.body).toContain('📌 状态：批次完成')
      expect(batch.body).toContain('📊 进度：12/12')
      expect(batch.body).toContain('❗ 失败：0')

      const glossary = db.prepare("SELECT title, body FROM notification_deliveries WHERE event = 'glossary_imported'").get() as any
      expect(glossary.title).toBe('📖 SubX 术语库导入完成')
      expect(glossary.body).toContain('📚 作用域：系列 demo-show')
      expect(glossary.body).toContain('📊 总计：120')
      expect(glossary.body).toContain('➕ 新增：30')
      expect(glossary.body).toContain('♻️ 更新：8')
      expect(glossary.body).toContain('⏭️ 跳过：82')

      const backfill = db.prepare("SELECT title, body FROM notification_deliveries WHERE event = 'backfill_done'").get() as any
      expect(backfill.title).toBe('📚 SubX 历史回填已入队')
      expect(backfill.body).toContain('📂 目录：Movies')
      expect(backfill.body).toContain('🔍 扫描：20 个视频')
      expect(backfill.body).toContain('➕ 加入队列：5 个')

      const test = db.prepare("SELECT title, body FROM notification_deliveries WHERE event = 'test'").get() as any
      expect(test.title).toBe('🔔 SubX 测试通知')
      expect(test.body).toContain('🔔 这是一条来自 SubX 的测试通知。')
      expect(test.body).toContain('🕒 时间：')
      expect(test.body).toContain('📡 渠道：All')
    } finally {
      processQueue.mockRestore()
      db.close()
      dbHolder.db = null
    }
  })
  it('signs webhook payloads with HMAC', async () => {
    const fetchMock = mockFetch()
    await sendChannel({
      id: 2,
      type: 'webhook',
      name: 'Webhook',
      enabled: true,
      config: { url: 'https://example.com/hook', method: 'POST', headers: { 'X-Test': '1' }, secret: 'secret', events: ['task_error'] }
    }, { event: 'task_error', title: '失败', body: '错误' })
    const [url, init] = fetchMock.mock.calls[0] as any
    expect(url).toBe('https://example.com/hook')
    expect(init.headers['X-Test']).toBe('1')
    expect(init.headers['X-SubX-Signature']).toMatch(/^sha256=[a-f0-9]{64}$/)
  })

  it('sends ntfy with title and priority headers', async () => {
    const fetchMock = mockFetch(async (_url: string, init: any) => {
      new Headers(init.headers)
      return { ok: true, text: async () => '' }
    })
    await sendChannel({
      id: 3,
      type: 'ntfy',
      name: 'ntfy',
      enabled: true,
      config: { url: 'https://ntfy.sh', topic: 'subx', token: 'tk', priority: 5, events: ['watch_error'] }
    }, { event: 'watch_error', title: '监控异常', body: '目录不可读' })
    const [url, init] = fetchMock.mock.calls[0] as any
    expect(url).toBe('https://ntfy.sh/subx')
    expect(init.headers.Title).toBe('SubX')
    expect(init.headers.Priority).toBe('5')
    expect(init.headers.Authorization).toBe('Bearer tk')
    expect(init.body).toContain('监控异常')
  })
})

describe('additional notification channels', () => {
  it('sends Discord webhook content', async () => {
    const fetchMock = mockFetch()
    await sendChannel({
      id: 4, type: 'discord', name: 'Discord', enabled: true,
      config: { url: 'https://discord.com/api/webhooks/1/abc', events: ['task_done'] }
    }, { event: 'task_done', title: '完成', body: '字幕完成' })
    const [url, init] = fetchMock.mock.calls[0] as any
    expect(url).toBe('https://discord.com/api/webhooks/1/abc')
    expect(JSON.parse(init.body).content).toContain('字幕完成')
  })

  it('sends Matrix room messages', async () => {
    const fetchMock = mockFetch()
    await sendChannel({
      id: 5, type: 'matrix', name: 'Matrix', enabled: true,
      config: { homeserverUrl: 'https://matrix.example.com', roomId: '!room:example.com', accessToken: 'token', events: ['task_error'] }
    }, { event: 'task_error', title: '失败', body: '错误' })
    const [url, init] = fetchMock.mock.calls[0] as any
    expect(url).toContain('/_matrix/client/v3/rooms/!room%3Aexample.com/send/m.room.message/')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body).msgtype).toBe('m.text')
  })

  it('sends WeCom text messages', async () => {
    const fetchMock = mockFetch()
    await sendChannel({
      id: 6, type: 'wecom', name: 'WeCom', enabled: true,
      config: { url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc', events: ['watch_error'] }
    }, { event: 'watch_error', title: '监控异常', body: '目录不可读' })
    const [url, init] = fetchMock.mock.calls[0] as any
    expect(url).toContain('qyapi.weixin.qq.com')
    expect(JSON.parse(init.body).msgtype).toBe('text')
  })
})
