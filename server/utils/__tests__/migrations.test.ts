import { describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { MIGRATIONS, runMigrations } from '../migrations'

function columnNames(db: Database.Database, table: string) {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(row => row.name)
}

describe('database migrations', () => {
  it('upgrades an old sqlite schema and is idempotent', () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE tasks (task_id TEXT PRIMARY KEY, file_path TEXT NOT NULL, model TEXT NOT NULL);
      CREATE TABLE task_responses (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL);
      CREATE TABLE task_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, message TEXT NOT NULL);
      CREATE TABLE task_review_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, subtitle_id TEXT NOT NULL);
    `)
    db.prepare('INSERT INTO schema_migrations (version) VALUES (1)').run()
    db.prepare('INSERT INTO schema_migrations (version) VALUES (2)').run()
    db.prepare("INSERT INTO task_review_entries (task_id, subtitle_id) VALUES ('task-1', '12')").run()
    db.prepare("INSERT INTO tasks (task_id, file_path, model) VALUES ('legacy-history-task', 'legacy.mkv', 'm')").run()

    runMigrations(db)

    expect(columnNames(db, 'tasks')).toEqual(expect.arrayContaining(['translation_mode', 'step_progress', 'track_policy_json']))
    expect(columnNames(db, 'task_responses')).toEqual(expect.arrayContaining(['prompt_tokens', 'total_tokens']))
    expect(columnNames(db, 'task_logs')).toContain('category')
    expect(columnNames(db, 'task_review_entries')).toEqual(expect.arrayContaining(['sort_order', 'quality_score', 'quality_issues']))
    expect(columnNames(db, 'task_proofread_cache')).toEqual(expect.arrayContaining(['fingerprint', 'result_json']))
    expect(db.prepare("SELECT sort_order FROM task_review_entries WHERE subtitle_id = '12'").get()).toEqual({ sort_order: 12 })
    expect(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all()).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }, { version: 5 }, { version: 6 }, { version: 7 }, { version: 8 }, { version: 9 }, { version: 10 }, { version: 11 }, { version: 12 }, { version: 13 }, { version: 14 }, { version: 15 }, { version: 16 }, { version: 17 }, { version: 18 }, { version: 19 }, { version: 20 }, { version: 21 }, { version: 22 }, { version: 23 }, { version: 24 }, { version: 25 }])
    expect(columnNames(db, 'tasks')).toContain('asr_checkpoint_key')
    expect(columnNames(db, 'tasks')).toContain('force_asr_refresh')
    expect(columnNames(db, 'tasks')).toContain('series_key')
    expect(columnNames(db, 'tasks')).toContain('pause_requested_at')
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='series_profiles'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='asr_checkpoints'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_task_logs_task_id'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_task_responses_task_chunk'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='review_jobs'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='library_coverage_index'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='coverage_auto_fill_policies'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='translation_memory'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='media_metadata_cache'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='cost_usage'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='coverage_snapshots'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='task_batches'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='glossary_entries'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='glossary_snapshots'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='task_review_versions'").get()).toBeTruthy()
    expect(columnNames(db, 'review_jobs')).toEqual(expect.arrayContaining(['kind', 'options_json', 'version_id']))
    expect(columnNames(db, 'notification_deliveries')).toEqual(expect.arrayContaining(['payload_json', 'title_template', 'body_template', 'format']))
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='queue_control'").get()).toBeTruthy()
    expect(columnNames(db, 'task_jobs')).toEqual(expect.arrayContaining(['batch_id', 'priority', 'scheduled_at', 'retry_policy_json', 'sort_order', 'claimed_at', 'wait_started_at']))
    expect(columnNames(db, 'tasks')).toContain('batch_id')
    expect(columnNames(db, 'tasks')).toContain('history_seq')
    expect(columnNames(db, 'library_coverage_index')).toEqual(expect.arrayContaining(['subtitle_match_source', 'audio_language', 'audio_track_title']))
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='task_sequence'").get()).toBeTruthy()
    expect(Number((db.prepare("SELECT history_seq FROM tasks WHERE task_id = 'legacy-history-task'").get() as any)?.history_seq || 0)).toBeGreaterThan(0)
    expect(columnNames(db, 'tasks')).toEqual(expect.arrayContaining(['queued_at', 'wait_total_ms', 'active_total_ms', 'retry_wait_total_ms', 'attempt_started_at']))
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='library_coverage_ignores'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_coverage_ignores_root_lang'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_coverage_ignores_root_path'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_task_jobs_claim_order'").get()).toBeTruthy()

    expect(() => runMigrations(db)).not.toThrow()
    expect(MIGRATIONS.some(migration => migration.version === 3)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 4)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 5)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 6)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 7)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 8)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 9)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 10)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 11)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 12)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 13)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 14)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 15)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 16)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 17)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 18)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 19)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 20)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 21)).toBe(true)
    expect(MIGRATIONS.some(migration => migration.version === 22)).toBe(true)
    expect(columnNames(db, 'tasks')).toContain('subtitle_style_json')
    expect(columnNames(db, 'tasks')).toEqual(expect.arrayContaining(['started_at', 'step_started_at', 'finished_at', 'paused_at', 'paused_total_ms']))
    db.close()
  })


  it('adds ASR checkpoint columns when upgrading from version 4', () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE tasks (task_id TEXT PRIMARY KEY, file_path TEXT NOT NULL, model TEXT NOT NULL);
    `)
    for (const version of [1, 2, 3, 4]) {
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version)
    }

    runMigrations(db)

    expect(columnNames(db, 'tasks')).toContain('asr_checkpoint_key')
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='asr_checkpoints'").get()).toBeTruthy()
    expect(db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()).toEqual({ version: 25 })
    db.close()
  })
  it('repairs a database already marked as version 5 without the checkpoint column', () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE tasks (task_id TEXT PRIMARY KEY, file_path TEXT NOT NULL, model TEXT NOT NULL);
      CREATE TABLE asr_checkpoints (checkpoint_key TEXT NOT NULL, chunk_index INTEGER NOT NULL, PRIMARY KEY (checkpoint_key, chunk_index));
    `)
    for (const version of [1, 2, 3, 4, 5]) {
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version)
    }

    runMigrations(db)

    expect(columnNames(db, 'tasks')).toContain('asr_checkpoint_key')
    expect(db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()).toEqual({ version: 25 })
    db.close()
  })

  it('backfills timing fields for existing tasks', () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE tasks (
        task_id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'queued',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `)
    for (const version of [1, 2, 3, 4, 5, 6, 7]) {
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version)
    }
    db.prepare("INSERT INTO tasks (task_id, status, created_at, updated_at) VALUES ('done-task', 'done', '2026-01-01 00:00:00', '2026-01-01 00:10:00')").run()
    db.prepare("INSERT INTO tasks (task_id, status, created_at, updated_at) VALUES ('queued-task', 'queued', '2026-01-01 00:00:00', '2026-01-01 00:00:00')").run()

    runMigrations(db)

    expect(db.prepare("SELECT started_at, finished_at FROM tasks WHERE task_id = 'done-task'").get()).toEqual({
      started_at: '2026-01-01 00:00:00',
      finished_at: '2026-01-01 00:10:00'
    })
    expect(db.prepare("SELECT started_at FROM tasks WHERE task_id = 'queued-task'").get()).toEqual({ started_at: null })
    db.close()
  })

  it('does not rewrite valid sort orders during the one-time backfill', () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE tasks (task_id TEXT PRIMARY KEY, file_path TEXT NOT NULL, model TEXT NOT NULL);
      CREATE TABLE task_responses (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL);
      CREATE TABLE task_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, message TEXT NOT NULL);
      CREATE TABLE task_review_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, subtitle_id TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0);
    `)
    db.prepare('INSERT INTO schema_migrations (version) VALUES (1)').run()
    db.prepare('INSERT INTO schema_migrations (version) VALUES (2)').run()
    db.prepare("INSERT INTO task_review_entries (task_id, subtitle_id, sort_order) VALUES ('task-1', '99', 0)").run()
    db.prepare("INSERT INTO task_review_entries (task_id, subtitle_id, sort_order) VALUES ('task-1', '100', 1)").run()

    runMigrations(db)

    expect(db.prepare("SELECT sort_order FROM task_review_entries WHERE subtitle_id = '99'").get()).toEqual({ sort_order: 0 })
    db.close()
  })

  it('upgrades version 18 databases for queue order, task timing and coverage ignores', () => {
    const db = new Database(':memory:')
    db.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE tasks (
        task_id TEXT PRIMARY KEY,
        file_path TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE task_jobs (
        task_id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'queued',
        priority INTEGER NOT NULL DEFAULT 0,
        next_run_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `)
    for (let version = 1; version <= 18; version += 1) {
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version)
    }
    db.prepare("INSERT INTO tasks (task_id, file_path, status, created_at, updated_at) VALUES ('task-done', '/media/done.mkv', 'done', '2026-01-01 00:00:00', '2026-01-01 00:10:00')").run()
    db.prepare("INSERT INTO tasks (task_id, file_path, status, created_at, updated_at) VALUES ('task-queued', '/media/queued.mkv', 'queued', '2026-01-02 00:00:00', '2026-01-02 00:00:00')").run()
    for (const taskId of ['job-c', 'job-a', 'job-b']) {
      db.prepare("INSERT INTO task_jobs (task_id, status, priority, next_run_at, created_at, updated_at) VALUES (?, 'queued', 5, '2026-01-01 00:00:00', '2026-01-01 00:00:00', '2026-01-01 00:00:00')").run(taskId)
    }

    runMigrations(db)

    expect(columnNames(db, 'tasks')).toEqual(expect.arrayContaining([
      'queued_at', 'wait_total_ms', 'active_total_ms', 'retry_wait_total_ms', 'attempt_started_at'
    ]))
    expect(columnNames(db, 'task_jobs')).toEqual(expect.arrayContaining(['sort_order', 'claimed_at', 'wait_started_at']))
    expect(db.prepare("SELECT queued_at, wait_total_ms, active_total_ms, retry_wait_total_ms FROM tasks WHERE task_id = 'task-done'").get()).toEqual({
      queued_at: '2026-01-01 00:00:00',
      wait_total_ms: 0,
      active_total_ms: 0,
      retry_wait_total_ms: 0
    })
    expect(db.prepare("SELECT queued_at FROM tasks WHERE task_id = 'task-queued'").get()).toEqual({ queued_at: '2026-01-02 00:00:00' })

    const ordered = db.prepare('SELECT task_id, sort_order FROM task_jobs ORDER BY sort_order').all()
    expect(ordered).toEqual([
      { task_id: 'job-a', sort_order: 1 },
      { task_id: 'job-b', sort_order: 2 },
      { task_id: 'job-c', sort_order: 3 }
    ])
    expect(ordered.every(row => (row as { sort_order: number | null }).sort_order !== null)).toBe(true)

    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='library_coverage_ignores'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_coverage_ignores_root_lang'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_coverage_ignores_root_path'").get()).toBeTruthy()
    expect(db.prepare('SELECT COUNT(*) AS count FROM tasks').get()).toEqual({ count: 2 })
    expect(db.prepare('SELECT COUNT(*) AS count FROM task_jobs').get()).toEqual({ count: 3 })

    expect(() => runMigrations(db)).not.toThrow()
    expect(db.prepare('SELECT task_id, sort_order FROM task_jobs ORDER BY sort_order').all()).toEqual(ordered)
    expect(db.prepare('SELECT COUNT(*) AS count FROM tasks').get()).toEqual({ count: 2 })
    expect(db.prepare('SELECT COUNT(*) AS count FROM task_jobs').get()).toEqual({ count: 3 })
    db.close()
  })
})
