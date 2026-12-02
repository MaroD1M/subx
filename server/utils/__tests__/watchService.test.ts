import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const tempRoot = mkdtempSync(join(tmpdir(), 'subx-watch-service-'))
const mediaRoot = join(tempRoot, 'media')
let db: any
let WatchService: typeof import('../watchService').WatchService
let buildDedupeKey: typeof import('../watchRules').buildDedupeKey
let folderId = 0
let originalPump: typeof WatchService.pump

beforeAll(async () => {
  process.env.DB_PATH = join(tempRoot, 'test.db')
  mkdirSync(mediaRoot, { recursive: true })
  db = (await import('../db')).useDb()
  db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('mediaRoots', ?, datetime('now'))").run(JSON.stringify([
    { id: 'root-1', name: 'Root', path: mediaRoot, enabled: true, order: 0, isDefault: true }
  ]))
  const watchServiceModule = await import('../watchService')
  WatchService = watchServiceModule.WatchService
  buildDedupeKey = (await import('../watchRules')).buildDedupeKey
  originalPump = WatchService.pump
  WatchService.pump = async () => {}
  const result = db.prepare(`
    INSERT INTO watch_folders (root_id, path, enabled, recursive, mode, rules_json, output_policy_json)
    VALUES ('root-1', '', 1, 1, 'new', ?, ?)
  `).run(JSON.stringify({ stableSeconds: 0 }), JSON.stringify({ targetLanguage: 'zh-CN', subtitleFormat: 'srt', outputMode: 'translated' }))
  folderId = Number(result.lastInsertRowid)
})

afterAll(() => {
  WatchService.pump = originalPump
  try { db?.close?.() } catch { /* ignore */ }
  rmSync(tempRoot, { recursive: true, force: true })
})

beforeEach(() => {
  db.prepare('DELETE FROM watch_events').run()
  db.prepare("DELETE FROM config WHERE key LIKE 'watch:catchup:%'").run()
})

function makeVideo(name: string) {
  const full = join(mediaRoot, name)
  writeFileSync(full, 'video')
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000)
  utimesSync(full, old, old)
  const info = statSync(full)
  return { full, size: info.size, mtimeMs: info.mtimeMs }
}

function insertEvent(path: string, size: number, mtimeMs: number, status: string, dedupeKey: string, taskId: string | null = null, error: string | null = null) {
  return db.prepare(`
    INSERT INTO watch_events (folder_id, path, size, mtime, status, task_id, error, dedupe_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(folderId, path, size, new Date(mtimeMs).toISOString(), status, taskId, error, dedupeKey)
}

describe('watch service event requeue', () => {
  it('revives a terminated event when the output is missing', async () => {
    const { full, size, mtimeMs } = makeVideo('Missing.mkv')
    const dedupeKey = buildDedupeKey('Missing.mkv', size, mtimeMs)
    insertEvent('Missing.mkv', size, mtimeMs, 'done', dedupeKey, 'old-task', 'old-error')

    const inserted = await WatchService.handleFile(folderId, full, 'poll')

    expect(inserted).toBe(true)
    const row = db.prepare('SELECT status, task_id, error, size, mtime FROM watch_events WHERE folder_id = ? AND dedupe_key = ?').get(folderId, dedupeKey) as any
    expect(row.status).toBe('pending')
    expect(row.task_id).toBeNull()
    expect(row.error).toBeNull()
    expect(row.size).toBe(size)
    expect(row.mtime).toBe(new Date(mtimeMs).toISOString())
  })

  it('keeps skipping a completed file while the output exists', async () => {
    const { full, size, mtimeMs } = makeVideo('Present.mkv')
    writeFileSync(join(mediaRoot, 'Present.zh-CN.srt'), 'subtitle')
    const dedupeKey = buildDedupeKey('Present.mkv', size, mtimeMs)
    insertEvent('Present.mkv', size, mtimeMs, 'done', dedupeKey, 'old-task', null)

    const inserted = await WatchService.handleFile(folderId, full, 'poll')

    expect(inserted).toBe(false)
    const row = db.prepare('SELECT status, task_id FROM watch_events WHERE folder_id = ? AND dedupe_key = ?').get(folderId, dedupeKey) as any
    expect(row.status).toBe('done')
    expect(row.task_id).toBe('old-task')
  })

  it('does not insert a duplicate while an active event exists', async () => {
    const { full, size, mtimeMs } = makeVideo('Active.mkv')
    insertEvent('Active.mkv', size, mtimeMs, 'pending', 'active-event-key')

    const inserted = await WatchService.handleFile(folderId, full, 'poll')

    expect(inserted).toBe(false)
    const count = db.prepare('SELECT COUNT(*) AS count FROM watch_events WHERE folder_id = ? AND path = ?').get(folderId, 'Active.mkv') as any
    expect(Number(count.count)).toBe(1)
  })
})

describe('watch service catch-up window', () => {
  it('uses the persisted watermark instead of watch event timestamps', () => {
    const watermark = '2026-01-01T00:00:00Z'
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES (?, ?, datetime('now'))")
      .run(`watch:catchup:${folderId}`, watermark)
    insertEvent('History.mkv', 1, Date.now(), 'done', 'history-key')
    db.prepare("UPDATE watch_events SET created_at = '2026-06-01 00:00:00' WHERE folder_id = ?").run(folderId)

    expect(WatchService.catchUpCutoff(folderId)).toBe(Date.parse(watermark))
  })

  it('falls back to seven days without history and honors the env override', () => {
    const previous = process.env.SUBX_WATCH_CATCHUP_HOURS
    try {
      delete process.env.SUBX_WATCH_CATCHUP_HOURS
      const before = Date.now()
      const cutoff = WatchService.catchUpCutoff(folderId)
      expect(cutoff).toBeGreaterThanOrEqual(before - 168 * 60 * 60 * 1000)
      expect(cutoff).toBeLessThanOrEqual(before - 168 * 60 * 60 * 1000 + 2000)

      process.env.SUBX_WATCH_CATCHUP_HOURS = '2'
      const overridden = WatchService.catchUpCutoff(folderId)
      expect(overridden).toBeGreaterThanOrEqual(Date.now() - 2 * 60 * 60 * 1000 - 2000)
      expect(overridden).toBeLessThanOrEqual(Date.now() - 2 * 60 * 60 * 1000 + 2000)
    } finally {
      if (previous === undefined) delete process.env.SUBX_WATCH_CATCHUP_HOURS
      else process.env.SUBX_WATCH_CATCHUP_HOURS = previous
    }
  })

  it('scans downtime files through the poll source', async () => {
    const sub = join(mediaRoot, 'catchup')
    mkdirSync(sub, { recursive: true })
    const full = join(sub, 'Downtime.mkv')
    writeFileSync(full, 'video')
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000)
    utimesSync(full, old, old)
    const result = db.prepare(`
      INSERT INTO watch_folders (root_id, path, enabled, recursive, mode, rules_json, output_policy_json)
      VALUES ('root-1', 'catchup', 1, 1, 'new', ?, ?)
    `).run(JSON.stringify({ stableSeconds: 0 }), JSON.stringify({ targetLanguage: 'zh-CN', subtitleFormat: 'srt', outputMode: 'translated' }))
    const catchupFolderId = Number(result.lastInsertRowid)

    const folder = await WatchService.getFolder(catchupFolderId)
    await WatchService.catchUpFolder(folder!)

    const row = db.prepare("SELECT status FROM watch_events WHERE folder_id = ? AND path = 'catchup/Downtime.mkv'").get(catchupFolderId) as any
    expect(row?.status).toBe('pending')
  })
})

describe('watch service terminal event handling', () => {
  it('does not auto revive failed events during polling', async () => {
    const { full, size, mtimeMs } = makeVideo('Failed.mkv')
    const dedupeKey = buildDedupeKey('Failed.mkv', size, mtimeMs)
    insertEvent('Failed.mkv', size, mtimeMs, 'failed', dedupeKey, null, 'boom')

    const inserted = await WatchService.handleFile(folderId, full, 'poll')

    expect(inserted).toBe(false)
    const row = db.prepare('SELECT status, error FROM watch_events WHERE folder_id = ? AND dedupe_key = ?').get(folderId, dedupeKey) as any
    expect(row.status).toBe('failed')
    expect(row.error).toBe('boom')
  })

  it('does not auto revive skipped events during polling', async () => {
    const { full, size, mtimeMs } = makeVideo('Skipped.mkv')
    const dedupeKey = buildDedupeKey('Skipped.mkv', size, mtimeMs)
    insertEvent('Skipped.mkv', size, mtimeMs, 'skipped', dedupeKey, null, 'manual')

    const inserted = await WatchService.handleFile(folderId, full, 'poll')

    expect(inserted).toBe(false)
    const row = db.prepare('SELECT status, error FROM watch_events WHERE folder_id = ? AND dedupe_key = ?').get(folderId, dedupeKey) as any
    expect(row.status).toBe('skipped')
  })

  it('marks a review task watch event as done', () => {
    db.prepare("INSERT INTO tasks (task_id, file_path, model, status) VALUES ('review-task', '/tmp/review.mkv', 'm', 'review')").run()
    insertEvent('Review.mkv', 1, Date.now(), 'processing', 'review-key', 'review-task')

    WatchService.finishTask('review-task', 'review')

    const row = db.prepare("SELECT status, error FROM watch_events WHERE task_id = 'review-task'").get() as any
    expect(row.status).toBe('done')
    expect(row.error).toBeNull()
  })
})

describe('watch service catch-up file times', () => {
  it('detects copied files that keep an old mtime but have a new ctime', async () => {
    const sub = join(mediaRoot, 'copied')
    mkdirSync(sub, { recursive: true })
    const full = join(sub, 'Copied.mkv')
    writeFileSync(full, 'video')
    const old = new Date(Date.now() - 3 * 60 * 60 * 1000)
    utimesSync(full, old, old)
    const folderResult = db.prepare(`
      INSERT INTO watch_folders (root_id, path, enabled, recursive, mode, rules_json, output_policy_json)
      VALUES ('root-1', 'copied', 1, 1, 'new', ?, ?)
    `).run(JSON.stringify({ stableSeconds: 0 }), JSON.stringify({ targetLanguage: 'zh-CN', subtitleFormat: 'srt', outputMode: 'translated' }))
    const copiedFolderId = Number(folderResult.lastInsertRowid)
    db.prepare("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES (?, ?, datetime('now'))")
      .run(`watch:catchup:${copiedFolderId}`, new Date(Date.now() - 60 * 60 * 1000).toISOString())

    const folder = await WatchService.getFolder(copiedFolderId)
    const result = await WatchService.catchUpFolder(folder!)

    expect(result.processed).toBe(1)
    const row = db.prepare("SELECT status FROM watch_events WHERE folder_id = ? AND path = 'copied/Copied.mkv'").get(copiedFolderId) as any
    expect(row?.status).toBe('pending')
    const watermark = db.prepare('SELECT value FROM config WHERE key = ?').get(`watch:catchup:${copiedFolderId}`) as any
    expect(Number.isFinite(Date.parse(watermark.value))).toBe(true)
  })
})
