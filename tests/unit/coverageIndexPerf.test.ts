import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'

const state = vi.hoisted(() => ({ db: null as any }))
vi.mock('../../server/utils/db', () => ({ useDb: () => state.db }))

const { buildCoverageIndexView } = await import('../../server/utils/coverageIndexView')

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
    ) VALUES ('root-perf', 'zh-CN', ?, ?, ?, ?, ?, ?, ?, '2026-12-03T00:00:00.000Z')
  `)
  const statuses = ['done', 'audio', 'missing', 'ignored', 'review', 'failed']
  db.exec('BEGIN')
  for (let index = 0; index < 5000; index += 1) {
    const status = statuses[index % statuses.length]!
    insert.run(
      `Shows/Series ${Math.floor(index / 100)}/S01E${String(index % 100).padStart(2, '0')}.mkv`,
      status,
      status === 'done' ? `Shows/Series ${Math.floor(index / 100)}/S01E${String(index % 100).padStart(2, '0')}.zh-CN.srt` : null,
      status === 'done' ? 'sidecar' : null,
      status === 'done' ? 'zh-CN' : null,
      status === 'audio' ? 'zh-CN' : null,
      status === 'audio' ? '国语' : null
    )
  }
  db.exec('COMMIT')
  state.db = db
})

afterAll(() => {
  state.db?.close()
})

describe('coverage index performance baseline', () => {
  it('builds a 5000-file index view within the baseline budget', () => {
    const started = performance.now()
    const view = buildCoverageIndexView('root-perf', 'zh-CN')
    const elapsed = performance.now() - started

    expect(Object.keys(view.entries)).toHaveLength(5000)
    expect(Object.keys(view.folders).length).toBeGreaterThan(0)
    expect(view.folders['Shows']?.status).toBe('missing')
    expect(elapsed).toBeLessThan(1500)
  })
})
