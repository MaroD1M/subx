export const SQLITE_SCHEMA_SQL = `    CREATE TABLE IF NOT EXISTS config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tasks (
      task_id TEXT PRIMARY KEY,
      file_path TEXT NOT NULL,
      root_id TEXT,
      series_key TEXT,
      batch_id TEXT,
      source_type TEXT NOT NULL DEFAULT 'embedded',
      track_index INTEGER,
      model TEXT NOT NULL,
      target_lang TEXT NOT NULL DEFAULT 'zh-CN',
      output_mode TEXT NOT NULL DEFAULT 'translated',
      style_preset TEXT NOT NULL DEFAULT 'default',
      style_prompt TEXT,
      source_lang TEXT,
      source_subtitle_path TEXT,
      asr_run_id INTEGER,
      asr_confidence REAL,
      asr_checkpoint_key TEXT,
      force_asr_refresh INTEGER NOT NULL DEFAULT 0,
      origin TEXT NOT NULL DEFAULT 'manual',
      watch_event_id INTEGER,
      content_title TEXT,
      content_background TEXT,
      custom_instructions TEXT,
      translation_mode TEXT NOT NULL DEFAULT 'non_stream',
      subtitle_format TEXT NOT NULL DEFAULT 'srt',
      subtitle_style_preset TEXT NOT NULL DEFAULT 'bilingual_simple',
      subtitle_style_json TEXT,
      bilingual_layout TEXT NOT NULL DEFAULT 'translated_first',
      force_retranslate INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      step_progress INTEGER NOT NULL DEFAULT 0,
      step_message TEXT,
      track_policy_json TEXT NOT NULL DEFAULT '{}',
      total_chunks INTEGER DEFAULT 0,
      done_chunks INTEGER DEFAULT 0,
      output_path TEXT,
      error TEXT,
      started_at TEXT,
      step_started_at TEXT,
      finished_at TEXT,
      paused_at TEXT,
      paused_total_ms INTEGER NOT NULL DEFAULT 0,
      pause_requested_at TEXT,
      queued_at TEXT,
      wait_total_ms INTEGER NOT NULL DEFAULT 0,
      active_total_ms INTEGER NOT NULL DEFAULT 0,
      retry_wait_total_ms INTEGER NOT NULL DEFAULT 0,
      attempt_started_at TEXT,
      history_seq INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS task_sequence (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      next_value INTEGER NOT NULL DEFAULT 1
    );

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
    );

    CREATE TABLE IF NOT EXISTS translations_cache (
      hash TEXT PRIMARY KEY,
      original_text TEXT NOT NULL,
      translated_text TEXT NOT NULL,
      model TEXT NOT NULL,
      target_language TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS task_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL DEFAULT 0,
      model TEXT,
      raw_request TEXT,
      raw_response TEXT,
      response_meta TEXT,
      prompt_tokens INTEGER DEFAULT 0,
      completion_tokens INTEGER DEFAULT 0,
      total_tokens INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transcription_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      engine TEXT,
      model TEXT,
      device TEXT,
      language TEXT,
      duration_ms INTEGER DEFAULT 0,
      rtf REAL DEFAULT 0,
      confidence REAL DEFAULT 0,
      raw_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS asr_segments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL,
      start_ms INTEGER NOT NULL,
      end_ms INTEGER NOT NULL,
      text TEXT NOT NULL,
      words_json TEXT,
      confidence REAL DEFAULT 0,
      no_speech_prob REAL DEFAULT 0,
      speaker TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );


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

    CREATE TABLE IF NOT EXISTS watch_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      root_id TEXT NOT NULL,
      path TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      recursive INTEGER NOT NULL DEFAULT 1,
      mode TEXT NOT NULL DEFAULT 'new',
      rules_json TEXT NOT NULL DEFAULT '{}',
      output_policy_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(root_id, path)
    );

    CREATE TABLE IF NOT EXISTS watch_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      folder_id INTEGER NOT NULL,
      path TEXT NOT NULL,
      size INTEGER NOT NULL DEFAULT 0,
      mtime TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      task_id TEXT,
      error TEXT,
      dedupe_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(folder_id, dedupe_key)
    );

    CREATE TABLE IF NOT EXISTS notification_channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      config_json TEXT NOT NULL DEFAULT '{}',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notification_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL,
      event TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      title_template TEXT NOT NULL DEFAULT '',
      body_template TEXT NOT NULL DEFAULT '',
      format TEXT NOT NULL DEFAULT 'text',
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      next_run_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_error TEXT,
      dedupe_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(dedupe_key)
    );

    CREATE TABLE IF NOT EXISTS api_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      prefix TEXT NOT NULL,
      scopes_json TEXT NOT NULL DEFAULT '[]',
      expires_at TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS integration_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      event TEXT,
      path TEXT,
      task_id TEXT,
      status TEXT NOT NULL DEFAULT 'received',
      error TEXT,
      payload_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS api_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_id INTEGER,
      token_name TEXT,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      status_code INTEGER,
      ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS translation_quality_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      provider TEXT,
      model TEXT,
      status TEXT NOT NULL DEFAULT 'done',
      entries_checked INTEGER NOT NULL DEFAULT 0,
      avg_score REAL NOT NULL DEFAULT 0,
      issues_json TEXT NOT NULL DEFAULT '[]',
      error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS translation_quality_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL,
      task_id TEXT NOT NULL,
      subtitle_id TEXT NOT NULL,
      score REAL NOT NULL DEFAULT 0,
      issues_json TEXT NOT NULL DEFAULT '[]',
      source_text TEXT,
      translated_text TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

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
      batch_id TEXT,
      priority INTEGER NOT NULL DEFAULT 0,
      sort_order REAL NOT NULL DEFAULT 0,
      claimed_at TEXT,
      scheduled_at TEXT,
      wait_started_at TEXT,
      retry_policy_json TEXT NOT NULL DEFAULT '{}',
      retry_category TEXT,
      last_retry_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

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
    );

    CREATE INDEX IF NOT EXISTS idx_review_jobs_status ON review_jobs(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_review_jobs_task ON review_jobs(task_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS task_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      step TEXT,
      category TEXT NOT NULL DEFAULT 'system',
      level TEXT NOT NULL DEFAULT 'info',
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS task_review_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      subtitle_id TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      original_text TEXT NOT NULL,
      translated_text TEXT,
      final_text TEXT,
      review_status TEXT NOT NULL DEFAULT 'translated',
      review_reasons TEXT NOT NULL DEFAULT '[]',
      asr_confidence REAL,
      quality_score REAL,
      quality_issues TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      selected INTEGER NOT NULL DEFAULT 0,
      edited INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(task_id, subtitle_id)
    );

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
    );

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
    );

    CREATE TABLE IF NOT EXISTS auth (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      passkey_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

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
    );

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
      subtitle_match_source TEXT,
      audio_language TEXT,
      audio_track_title TEXT,
      file_mtime TEXT,
      scanned_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (root_id, target_language, path)
    );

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
    );

    CREATE INDEX IF NOT EXISTS idx_coverage_ignores_root_lang ON library_coverage_ignores(root_id, target_language);
    CREATE INDEX IF NOT EXISTS idx_coverage_ignores_root_path ON library_coverage_ignores(root_id, path);

    CREATE TABLE IF NOT EXISTS coverage_snapshots (
      root_id TEXT NOT NULL,
      target_language TEXT NOT NULL,
      include_embedded INTEGER NOT NULL DEFAULT 1,
      scanned_at TEXT NOT NULL DEFAULT (datetime('now')),
      truncated INTEGER NOT NULL DEFAULT 0,
      result_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (root_id, target_language, include_embedded)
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

    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`
