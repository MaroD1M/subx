import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'

const state = vi.hoisted(() => ({ db: null as any }))

vi.mock('../db', () => ({ useDb: () => state.db }))

const { buildCoverageIndexView } = await import('../coverageIndexView')

beforeAll(() => {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE library_coverage_index (
      root_id TEXT NOT NULL,
      target_language TEXT NOT NULL,
      path TEXT NOT NULL,
      status TEXT NOT NULL,
      subtitle_path TEXT,
      subtitle_source TEXT,
      matched_language TEXT,
      audio_language TEXT,
      audio_track_title TEXT,
      scanned_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (root_id, target_language, path)
    );
    CREATE TABLE library_coverage_ignores (
      root_id TEXT NOT NULL,
      target_language TEXT NOT NULL DEFAULT '*',
      path TEXT NOT NULL,
      reason TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      file_size INTEGER,
      file_mtime TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (root_id, target_language, path)
    );
  `)
  const insert = db.prepare(`
    INSERT INTO library_coverage_index (
      root_id, target_language, path, status, subtitle_path, subtitle_source,
      matched_language, audio_language, audio_track_title, scanned_at
    ) VALUES (?, 'zh-CN', ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  insert.run('root-1', 'Shows/Demo/S01E01.mkv', 'done', 'Shows/Demo/S01E01.zh-CN.srt', 'sidecar', 'zh-CN', null, null, '2026-01-01T00:00:00.000Z')
  insert.run('root-1', 'Shows/Demo/S01E02.mkv', 'audio', null, null, null, 'zh-CN', '国语', '2026-01-01T00:01:00.000Z')
  insert.run('root-1', 'Shows/Demo/S01E03.mkv', 'missing', null, null, null, null, null, '2026-01-01T00:01:00.000Z')
  insert.run('root-1', 'Shows/Demo/S01E04.mkv', 'missing', null, null, null, null, null, '2026-01-01T00:01:00.000Z')
  insert.run('root-1', 'Shows/Other/S01E01.mkv', 'missing', null, null, null, null, null, '2026-01-01T00:02:00.000Z')
  db.prepare(`
    INSERT INTO library_coverage_ignores (root_id, target_language, path, source)
    VALUES ('root-1', 'zh-CN', 'Shows/Demo/S01E04.mkv', 'manual')
  `).run()
  state.db = db
})

afterAll(() => {
  state.db?.close()
})

describe('coverage index view', () => {
  it('returns per-file coverage and folder aggregates with ignores applied', () => {
    const view = buildCoverageIndexView('root-1', 'zh_CN')
    expect(view.hasCache).toBe(true)
    expect(view.targetLanguage).toBe('zh-CN')
    expect(view.cachedAt).toBe('2026-01-01T00:02:00.000Z')
    expect(view.entries['Shows/Demo/S01E02.mkv']).toMatchObject({
      status: 'audio',
      audioLanguage: 'zh-CN',
      audioTrackTitle: '国语'
    })
    expect(view.entries['Shows/Demo/S01E04.mkv']).toMatchObject({ status: 'ignored' })
    expect(view.folders['Shows/Demo']).toMatchObject({
      status: 'missing',
      counts: { done: 1, audio: 1, missing: 1, ignored: 1 }
    })
    expect(view.folders['Shows']).toMatchObject({
      status: 'missing',
      counts: { done: 1, audio: 1, missing: 2, ignored: 1 }
    })
  })
})
