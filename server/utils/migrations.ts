import { logger } from './logger'

export interface Migration {
  version: number
  name: string
  up: (db: any) => void
}

function hasSqliteColumn(db: any, table: string, column: string) {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  return rows.some(row => String(row.name) === column)
}

function ensureColumn(db: any, table: string, column: string, definition: string) {
  if (!hasSqliteColumn(db, table, column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

function hasTable(db: any, table: string): boolean {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(table))
}

function ensureIndex(db: any, table: string, index: string, columns: string) {
  if (!hasTable(db, table)) return
  db.exec(`CREATE INDEX IF NOT EXISTS ${index} ON ${table}(${columns})`)
}

function ensureLegacyColumns(db: any) {
  const columns: Array<[string, string, string]> = [
    ['tasks', 'style_preset', "TEXT NOT NULL DEFAULT 'default'"],
    ['tasks', 'style_prompt', 'TEXT'],
    ['tasks', 'source_lang', 'TEXT'],
    ['tasks', 'source_subtitle_path', 'TEXT'],
    ['tasks', 'asr_run_id', 'INTEGER'],
    ['tasks', 'asr_confidence', 'REAL'],
    ['tasks', 'asr_checkpoint_key', 'TEXT'],
    ['tasks', 'origin', "TEXT NOT NULL DEFAULT 'manual'"],
    ['tasks', 'watch_event_id', 'INTEGER'],
    ['tasks', 'content_title', 'TEXT'],
    ['tasks', 'content_background', 'TEXT'],
    ['tasks', 'custom_instructions', 'TEXT'],
    ['tasks', 'root_id', 'TEXT'],
    ['tasks', 'series_key', 'TEXT'],
    ['tasks', 'bilingual_layout', "TEXT NOT NULL DEFAULT 'translated_first'"],
    ['tasks', 'subtitle_style_preset', "TEXT NOT NULL DEFAULT 'bilingual_simple'"],
    ['tasks', 'subtitle_style_json', 'TEXT'],
    ['tasks', 'subtitle_format', "TEXT NOT NULL DEFAULT 'srt'"],
    ['tasks', 'translation_mode', "TEXT NOT NULL DEFAULT 'non_stream'"],
    ['tasks', 'force_retranslate', 'INTEGER NOT NULL DEFAULT 0'],
    ['tasks', 'step_progress', 'INTEGER NOT NULL DEFAULT 0'],
    ['tasks', 'step_message', 'TEXT'],
    ['tasks', 'track_policy_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['task_responses', 'chunk_index', 'INTEGER NOT NULL DEFAULT 0'],
    ['task_responses', 'model', 'TEXT'],
    ['task_responses', 'raw_request', 'TEXT'],
    ['task_responses', 'response_meta', 'TEXT'],
    ['task_responses', 'prompt_tokens', 'INTEGER DEFAULT 0'],
    ['task_responses', 'completion_tokens', 'INTEGER DEFAULT 0'],
    ['task_responses', 'total_tokens', 'INTEGER DEFAULT 0'],
    ['task_logs', 'category', "TEXT NOT NULL DEFAULT 'system'"],
    ['task_review_entries', 'sort_order', 'INTEGER NOT NULL DEFAULT 0'],
    ['task_review_entries', 'asr_confidence', 'REAL'],
    ['task_review_entries', 'quality_score', 'REAL'],
    ['task_review_entries', 'quality_issues', "TEXT NOT NULL DEFAULT '[]'"]
  ]
  for (const [table, column, definition] of columns) {
    ensureColumn(db, table, column, definition)
  }
}

function ensureProofreadCache(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_proofread_cache (
      task_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      provider_type TEXT NOT NULL DEFAULT '',
      entry_count INTEGER NOT NULL DEFAULT 0,
      total_entries INTEGER NOT NULL DEFAULT 0,
      result_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (task_id, kind)
    )
  `)
}

function ensureSeriesProfiles(db: any) {
  ensureColumn(db, 'tasks', 'series_key', 'TEXT')
  db.exec(`
    CREATE TABLE IF NOT EXISTS series_profiles (
      series_key TEXT PRIMARY KEY,
      root_id TEXT,
      title TEXT NOT NULL DEFAULT '',
      background TEXT NOT NULL DEFAULT '',
      glossary_json TEXT NOT NULL DEFAULT '{}',
      summary TEXT NOT NULL DEFAULT '',
      last_task_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
}

function ensureAsrCheckpoints(db: any) {
  ensureColumn(db, 'tasks', 'asr_checkpoint_key', 'TEXT')
  db.exec(`
    CREATE TABLE IF NOT EXISTS asr_checkpoints (
      checkpoint_key TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      start_ms INTEGER NOT NULL,
      end_ms INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'done',
      language TEXT,
      confidence REAL DEFAULT 0,
      engine TEXT,
      model TEXT,
      segments_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (checkpoint_key, chunk_index)
    )
  `)
  if (hasTable(db, 'asr_checkpoints')) {
    ensureColumn(db, 'asr_checkpoints', 'updated_at', "TEXT NOT NULL DEFAULT (datetime('now'))")
  }
  ensureIndex(db, 'asr_checkpoints', 'idx_asr_checkpoints_updated_at', 'updated_at')
}


function ensureIntelligenceTables(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS library_coverage_index (
      root_id TEXT NOT NULL,
      target_language TEXT NOT NULL,
      path TEXT NOT NULL,
      status TEXT NOT NULL,
      task_id TEXT,
      task_status TEXT,
      subtitle_path TEXT,
      subtitle_source TEXT,
      matched_language TEXT,
      embedded_track_title TEXT,
      file_mtime TEXT,
      scanned_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (root_id, target_language, path)
    );
    CREATE TABLE IF NOT EXISTS coverage_auto_fill_policies (
      root_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      target_language TEXT NOT NULL DEFAULT 'zh-CN',
      schedule_type TEXT NOT NULL DEFAULT 'daily',
      interval_hours INTEGER NOT NULL DEFAULT 24,
      daily_time TEXT NOT NULL DEFAULT '03:00',
      run_window_start TEXT NOT NULL DEFAULT '',
      run_window_end TEXT NOT NULL DEFAULT '',
      max_tasks_per_run INTEGER NOT NULL DEFAULT 10,
      skip_recent_days INTEGER NOT NULL DEFAULT 1,
      include_embedded INTEGER NOT NULL DEFAULT 1,
      output_policy_json TEXT NOT NULL DEFAULT '{}',
      last_run_at TEXT,
      last_run_status TEXT NOT NULL DEFAULT 'idle',
      last_run_summary TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS translation_memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_language TEXT NOT NULL,
      source_hash TEXT NOT NULL,
      source_text TEXT NOT NULL,
      translated_text TEXT NOT NULL,
      series_key TEXT NOT NULL DEFAULT '',
      source_kind TEXT NOT NULL DEFAULT 'review',
      confidence REAL NOT NULL DEFAULT 0.9,
      use_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(target_language, source_hash, series_key)
    );
    CREATE TABLE IF NOT EXISTS media_metadata_cache (
      cache_key TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL DEFAULT '{}',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS cost_usage (
      task_id TEXT PRIMARY KEY,
      model TEXT NOT NULL DEFAULT '',
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  ensureIndex(db, 'library_coverage_index', 'idx_coverage_index_root_status', 'root_id, target_language, status')
  ensureIndex(db, 'translation_memory', 'idx_translation_memory_lookup', 'target_language, source_hash')
  ensureIndex(db, 'translation_memory', 'idx_translation_memory_series', 'target_language, series_key')
  ensureIndex(db, 'cost_usage', 'idx_cost_usage_created', 'created_at')
}

function ensurePauseRequestAndCoverageSnapshots(db: any) {
  ensureColumn(db, 'tasks', 'pause_requested_at', 'TEXT')
  db.exec(`
    CREATE TABLE IF NOT EXISTS coverage_snapshots (
      root_id TEXT NOT NULL,
      target_language TEXT NOT NULL,
      include_embedded INTEGER NOT NULL DEFAULT 1,
      scanned_at TEXT NOT NULL DEFAULT (datetime('now')),
      truncated INTEGER NOT NULL DEFAULT 0,
      result_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (root_id, target_language, include_embedded)
    )
  `)
  ensureIndex(db, 'coverage_snapshots', 'idx_coverage_snapshots_scanned', 'scanned_at')
}


function ensureTaskBatches(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_jobs (
      task_id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'queued',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      next_run_at TEXT NOT NULL DEFAULT (datetime('now')),
      locked_by TEXT,
      locked_at TEXT,
      heartbeat_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
  ensureColumn(db, 'tasks', 'batch_id', 'TEXT')
  ensureColumn(db, 'task_jobs', 'batch_id', 'TEXT')
  ensureColumn(db, 'task_jobs', 'priority', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'task_jobs', 'scheduled_at', 'TEXT')
  ensureColumn(db, 'task_jobs', 'retry_policy_json', "TEXT NOT NULL DEFAULT '{}'")
  ensureColumn(db, 'task_jobs', 'retry_category', 'TEXT')
  ensureColumn(db, 'task_jobs', 'last_retry_at', 'TEXT')

  db.exec(`
    CREATE TABLE IF NOT EXISTS task_batches (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued',
      priority INTEGER NOT NULL DEFAULT 0,
      scheduled_at TEXT,
      policy_json TEXT NOT NULL DEFAULT '{}',
      task_count INTEGER NOT NULL DEFAULT 0,
      completed_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      started_at TEXT,
      finished_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS queue_control (
      id INTEGER PRIMARY KEY,
      paused INTEGER NOT NULL DEFAULT 0,
      paused_at TEXT,
      paused_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  db.prepare('INSERT OR IGNORE INTO queue_control (id) VALUES (1)').run()
  ensureIndex(db, 'task_jobs', 'idx_task_jobs_claim', 'status, priority, next_run_at')
  ensureIndex(db, 'tasks', 'idx_tasks_batch_id', 'batch_id')
  ensureIndex(db, 'task_batches', 'idx_task_batches_created_at', 'created_at DESC')
}


function ensureGlossaryTables(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS glossary_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      target TEXT NOT NULL,
      source_lang TEXT NOT NULL DEFAULT '',
      target_lang TEXT NOT NULL DEFAULT '',
      scope_type TEXT NOT NULL DEFAULT 'global',
      scope_key TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      priority INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      locked INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(scope_type, scope_key, source_lang, target_lang, source)
    );
    CREATE TABLE IF NOT EXISTS glossary_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id INTEGER,
      version INTEGER NOT NULL DEFAULT 1,
      action TEXT NOT NULL DEFAULT 'update',
      before_json TEXT NOT NULL DEFAULT 'null',
      after_json TEXT NOT NULL DEFAULT 'null',
      batch_id TEXT,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS glossary_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL DEFAULT '',
      scope_type TEXT NOT NULL DEFAULT 'global',
      scope_key TEXT NOT NULL DEFAULT '',
      entries_json TEXT NOT NULL DEFAULT '[]',
      entry_count INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS glossary_imports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL DEFAULT '',
      format TEXT NOT NULL DEFAULT 'csv',
      scope_type TEXT NOT NULL DEFAULT 'global',
      scope_key TEXT NOT NULL DEFAULT '',
      total INTEGER NOT NULL DEFAULT 0,
      inserted INTEGER NOT NULL DEFAULT 0,
      updated INTEGER NOT NULL DEFAULT 0,
      skipped INTEGER NOT NULL DEFAULT 0,
      errors_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  const insert = db.prepare(`
    INSERT OR IGNORE INTO glossary_entries (
      source, target, source_lang, target_lang, scope_type, scope_key, category, notes, priority, enabled, locked, version, created_by, updated_by, created_at, updated_at
    ) VALUES (?, ?, '', '', ?, ?, '', '', 0, 1, 0, 1, 'migration', 'migration', datetime('now'), datetime('now'))
  `)
  const normalize = (input: unknown) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
    const result: Record<string, string> = {}
    for (const [rawKey, rawValue] of Object.entries(input as Record<string, unknown>).slice(0, 500)) {
      const key = String(rawKey ?? '').trim().slice(0, 200)
      const value = String(rawValue ?? '').trim().slice(0, 2000)
      if (key && value) result[key] = value
    }
    return result
  }

  try {
    const row = db.prepare("SELECT value FROM config WHERE key = 'glossary'").get() as { value?: string } | undefined
    if (row?.value) {
      const glossary = normalize(JSON.parse(String(row.value)))
      for (const [source, target] of Object.entries(glossary)) insert.run(source, target, 'global', '')
    }
  } catch { /* legacy glossary is best effort */ }

  if (hasTable(db, 'series_profiles')) {
    try {
      const rows = db.prepare('SELECT series_key, glossary_json FROM series_profiles').all() as Array<{ series_key?: string, glossary_json?: string }>
      for (const row of rows) {
        const seriesKey = String(row.series_key || '')
        if (!seriesKey || !row.glossary_json) continue
        const glossary = normalize(JSON.parse(String(row.glossary_json)))
        for (const [source, target] of Object.entries(glossary)) insert.run(source, target, 'series', seriesKey)
      }
    } catch { /* legacy series glossary is best effort */ }
  }

  ensureIndex(db, 'glossary_entries', 'idx_glossary_entries_scope', 'scope_type, scope_key, enabled')
  ensureIndex(db, 'glossary_entries', 'idx_glossary_entries_source', 'source')
  ensureIndex(db, 'glossary_entries', 'idx_glossary_entries_lang', 'source_lang, target_lang')
  ensureIndex(db, 'glossary_versions', 'idx_glossary_versions_entry', 'entry_id, created_at DESC')
  ensureIndex(db, 'glossary_imports', 'idx_glossary_imports_created', 'created_at DESC')
}


function ensureReviewVersions(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_review_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      version_no INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'manual',
      source TEXT NOT NULL DEFAULT 'system',
      model TEXT,
      provider_type TEXT,
      fingerprint TEXT NOT NULL DEFAULT '',
      settings_json TEXT NOT NULL DEFAULT '{}',
      entries_json TEXT NOT NULL DEFAULT '[]',
      entry_count INTEGER NOT NULL DEFAULT 0,
      edited_count INTEGER NOT NULL DEFAULT 0,
      quality_avg REAL,
      note TEXT,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(task_id, version_no)
    )
  `)
  ensureIndex(db, 'task_review_versions', 'idx_task_review_versions_task', 'task_id, created_at DESC')
}


function ensureReviewJobOptions(db: any) {
  if (!hasTable(db, 'review_jobs')) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS review_jobs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        subtitle_ids_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'queued',
        kind TEXT NOT NULL DEFAULT 'retranslate',
        options_json TEXT NOT NULL DEFAULT '{}',
        version_id INTEGER,
        total INTEGER NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        result_json TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        started_at TEXT,
        finished_at TEXT
      )
    `)
  }
  ensureColumn(db, 'review_jobs', 'kind', "TEXT NOT NULL DEFAULT 'retranslate'")
  ensureColumn(db, 'review_jobs', 'options_json', "TEXT NOT NULL DEFAULT '{}'")
  ensureColumn(db, 'review_jobs', 'version_id', 'INTEGER')
  ensureIndex(db, 'review_jobs', 'idx_review_jobs_status', 'status, created_at')
  ensureIndex(db, 'review_jobs', 'idx_review_jobs_task', 'task_id, created_at DESC')
}


function ensureNotificationTemplates(db: any) {
  if (!hasTable(db, 'notification_deliveries')) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS notification_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel_id INTEGER NOT NULL,
        event TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_error TEXT,
        dedupe_key TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(dedupe_key)
      )
    `)
  }
  ensureColumn(db, 'notification_deliveries', 'payload_json', "TEXT NOT NULL DEFAULT '{}'")
  ensureColumn(db, 'notification_deliveries', 'title_template', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, 'notification_deliveries', 'body_template', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, 'notification_deliveries', 'format', "TEXT NOT NULL DEFAULT 'text'")
}

function ensureCoverageIgnores(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS library_coverage_ignores (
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
    )
  `)
  ensureIndex(db, 'library_coverage_ignores', 'idx_coverage_ignores_root_lang', 'root_id, target_language')
  ensureIndex(db, 'library_coverage_ignores', 'idx_coverage_ignores_root_path', 'root_id, path')
}

function ensureCoveragePersistState(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS coverage_persist_state (
      root_id TEXT NOT NULL,
      target_language TEXT NOT NULL,
      last_success_at TEXT,
      last_error_at TEXT,
      last_error TEXT,
      last_error_targets TEXT NOT NULL DEFAULT '[]',
      last_outcome TEXT NOT NULL DEFAULT 'success',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (root_id, target_language)
    )
  `)
}

export const MIGRATIONS: Migration[] = [
  {
    version: 3,
    name: 'baseline-columns-and-proofread-cache',
    up(db) {
      ensureLegacyColumns(db)
      ensureProofreadCache(db)
      const stats = db.prepare(`
        SELECT COUNT(*) AS total, SUM(CASE WHEN sort_order = 0 THEN 1 ELSE 0 END) AS zero_rows
        FROM task_review_entries
      `).get() as { total?: number | string, zero_rows?: number | string }
      const total = Number(stats?.total || 0)
      const zeroRows = Number(stats?.zero_rows || 0)
      if (total > 0 && zeroRows === total) {
        db.exec('UPDATE task_review_entries SET sort_order = CAST(subtitle_id AS INTEGER) WHERE sort_order = 0')
      }
    }
  },
  {
    version: 4,
    name: 'task-query-indexes',
    up(db) {
      ensureIndex(db, 'task_logs', 'idx_task_logs_task_id', 'task_id, id')
      ensureIndex(db, 'task_responses', 'idx_task_responses_task_chunk', 'task_id, chunk_index')
      ensureIndex(db, 'integration_events', 'idx_integration_events_dedupe', 'source, event, path, status, created_at')
    }
  },
  {
    version: 5,
    name: 'asr-checkpoints',
    up(db) {
      ensureAsrCheckpoints(db)
    }
  },
  {
    version: 6,
    name: 'repair-asr-checkpoint-column',
    up(db) {
      ensureAsrCheckpoints(db)
    }
  },
  {
    version: 7,
    name: 'subtitle-style-json',
    up(db) {
      ensureColumn(db, 'tasks', 'subtitle_style_json', 'TEXT')
    }
  },
  {
    version: 8,
    name: 'task-timing',
    up(db) {
      ensureColumn(db, 'tasks', 'started_at', 'TEXT')
      ensureColumn(db, 'tasks', 'step_started_at', 'TEXT')
      ensureColumn(db, 'tasks', 'finished_at', 'TEXT')
      ensureColumn(db, 'tasks', 'paused_at', 'TEXT')
      ensureColumn(db, 'tasks', 'paused_total_ms', 'INTEGER NOT NULL DEFAULT 0')
      try {
        db.exec("UPDATE tasks SET started_at = created_at WHERE started_at IS NULL AND status <> 'queued'")
        db.exec('UPDATE tasks SET step_started_at = COALESCE(started_at, created_at) WHERE step_started_at IS NULL')
        db.exec("UPDATE tasks SET finished_at = updated_at WHERE finished_at IS NULL AND status IN ('done', 'error', 'cancelled', 'review')")
      } catch {
        // Very old or partially initialized schemas may not have created_at/updated_at yet.
      }
    }
  },
  {
    version: 9,
    name: 'review-jobs',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS review_jobs (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL,
          subtitle_ids_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'queued',
          total INTEGER NOT NULL DEFAULT 0,
          completed INTEGER NOT NULL DEFAULT 0,
          error TEXT,
          result_json TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          started_at TEXT,
          finished_at TEXT
        )
      `)
      db.exec('CREATE INDEX IF NOT EXISTS idx_review_jobs_status ON review_jobs(status, created_at)')
      db.exec('CREATE INDEX IF NOT EXISTS idx_review_jobs_task ON review_jobs(task_id, created_at DESC)')
    }
  },
  {
    version: 10,
    name: 'series-profiles',
    up(db) {
      ensureSeriesProfiles(db)
    }
  },
  {
    version: 11,
    name: 'coverage-fill-memory-metadata-cost',
    up(db) {
      ensureIntelligenceTables(db)
    }
  },
  {
    version: 12,
    name: 'pause-request-and-coverage-snapshots',
    up(db) {
      ensurePauseRequestAndCoverageSnapshots(db)
    }
  },
  {
    version: 13,
    name: 'task-batches-and-queue-control',
    up(db) {
      ensureTaskBatches(db)
    }
  },
  {
    version: 14,
    name: 'glossary-management',
    up(db) {
      ensureGlossaryTables(db)
    }
  },
  {
    version: 15,
    name: 'review-versions',
    up(db) {
      ensureReviewVersions(db)
    }
  },
  {
    version: 16,
    name: 'review-job-options',
    up(db) {
      ensureReviewJobOptions(db)
    }
  },
  {
    version: 17,
    name: 'notification-templates',
    up(db) {
      ensureNotificationTemplates(db)
    }
  },
  {
    version: 18,
    name: 'force-asr-refresh',
    up(db) {
      ensureColumn(db, 'tasks', 'force_asr_refresh', 'INTEGER NOT NULL DEFAULT 0')
    }
  },
  {
    version: 19,
    name: 'queue-order',
    up(db) {
      ensureColumn(db, 'task_jobs', 'sort_order', 'REAL NOT NULL DEFAULT 0')
      ensureColumn(db, 'task_jobs', 'claimed_at', 'TEXT')
      if (hasTable(db, 'task_jobs')) {
        let rows: Array<{ task_id: string, priority?: number, sort_order?: number }> = []
        try {
          rows = db.prepare('SELECT task_id, priority, sort_order FROM task_jobs ORDER BY priority, next_run_at, created_at, task_id').all()
        } catch {
          rows = db.prepare('SELECT task_id FROM task_jobs ORDER BY task_id').all()
        }
        const counters = new Map<string, number>()
        const update = db.prepare('UPDATE task_jobs SET sort_order = ? WHERE task_id = ?')
        for (const row of rows) {
          const key = String(row.priority ?? 0)
          const next = (counters.get(key) || 0) + 1
          counters.set(key, next)
          if (Number(row.sort_order || 0) === 0) update.run(next, row.task_id)
        }
      }
      ensureIndex(db, 'task_jobs', 'idx_task_jobs_claim_order', 'status, priority, sort_order, next_run_at')
    }
  },
  {
    version: 20,
    name: 'task-wait-timing',
    up(db) {
      ensureColumn(db, 'tasks', 'queued_at', 'TEXT')
      ensureColumn(db, 'tasks', 'wait_total_ms', 'INTEGER NOT NULL DEFAULT 0')
      ensureColumn(db, 'tasks', 'active_total_ms', 'INTEGER NOT NULL DEFAULT 0')
      ensureColumn(db, 'tasks', 'retry_wait_total_ms', 'INTEGER NOT NULL DEFAULT 0')
      ensureColumn(db, 'tasks', 'attempt_started_at', 'TEXT')
      try {
        db.exec('UPDATE tasks SET queued_at = COALESCE(created_at, queued_at) WHERE queued_at IS NULL')
      } catch {
        // Very old or partially initialized schemas may not have created_at yet.
      }
    }
  },
  {
    version: 21,
    name: 'coverage-ignores',
    up(db) {
      ensureCoverageIgnores(db)
    }
  },
  {
    version: 22,
    name: 'task-job-wait-started',
    up(db) {
      ensureColumn(db, 'task_jobs', 'wait_started_at', 'TEXT')
    }
  },
  {
    version: 23,
    name: 'coverage-persist-state',
    up(db) {
      ensureCoveragePersistState(db)
    }
  },
  {
    version: 24,
    name: 'task-history-sequence',
    up(db) {
      ensureColumn(db, 'tasks', 'history_seq', 'INTEGER')
      db.exec(`
        CREATE TABLE IF NOT EXISTS task_sequence (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          next_value INTEGER NOT NULL DEFAULT 1
        );
        UPDATE tasks SET history_seq = rowid WHERE history_seq IS NULL;
        INSERT OR REPLACE INTO task_sequence (id, next_value)
        SELECT 1, COALESCE(MAX(history_seq), 0) + 1 FROM tasks;
        CREATE INDEX IF NOT EXISTS idx_tasks_history_seq ON tasks(history_seq);
      `)
    }
  },
  {
    version: 25,
    name: 'coverage-audio-status',
    up(db) {
      ensureIntelligenceTables(db)
      ensureColumn(db, 'library_coverage_index', 'subtitle_match_source', 'TEXT')
      ensureColumn(db, 'library_coverage_index', 'audio_language', 'TEXT')
      ensureColumn(db, 'library_coverage_index', 'audio_track_title', 'TEXT')
    }
  },
]

export function runMigrations(db: any) {
  for (const migration of MIGRATIONS) {
    db.exec('BEGIN')
    try {
      const applied = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(migration.version)
      if (applied) {
        db.exec('COMMIT')
        continue
      }
      migration.up(db)
      db.prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)').run(migration.version)
      db.exec('COMMIT')
      logger.info({ version: migration.version, name: migration.name, dialect: 'sqlite' }, 'database migration applied')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
      throw error
    }
  }
}
