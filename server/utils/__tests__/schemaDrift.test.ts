import { describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { SQLITE_SCHEMA_SQL } from '../schema'
import { MIGRATIONS, runMigrations } from '../migrations'

interface ColumnMeta {
  name: string
  type: string
  default: string | null
  notNull: boolean
}

function collectTables(db: Database.Database) {
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>).map(row => row.name)
  const result = new Map<string, ColumnMeta[]>()
  for (const table of tables) {
    const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string, type: string, dflt_value: string | null, notnull: number }>).map(row => ({
      name: row.name,
      type: String(row.type || '').toUpperCase(),
      default: row.dflt_value == null ? null : String(row.dflt_value),
      notNull: Number(row.notnull) === 1
    }))
    result.set(table, columns)
  }
  return result
}

function baselineTables() {
  const db = new Database(':memory:')
  try {
    db.exec(SQLITE_SCHEMA_SQL)
    return collectTables(db)
  } finally {
    db.close()
  }
}

function migratedTables() {
  const db = new Database(':memory:')
  try {
    db.exec(SQLITE_SCHEMA_SQL)
    runMigrations(db)
    return collectTables(db)
  } finally {
    db.close()
  }
}

describe('database schema baseline', () => {
  it('keeps the SQLite baseline table names aligned with migrations', () => {
    const baseline = baselineTables()
    const migrated = migratedTables()
    expect(Array.from(migrated.keys()).sort()).toEqual(Array.from(baseline.keys()).sort())
  })

  it('keeps the SQLite baseline columns aligned with migrations', () => {
    const baseline = baselineTables()
    const migrated = migratedTables()
    for (const [table, columns] of baseline) {
      expect(migrated.get(table), `missing table ${table} after migrations`).toBeDefined()
      expect(new Set(migrated.get(table)!.map(item => item.name)), `column drift in ${table}`).toEqual(new Set(columns.map(item => item.name)))
    }
  })

  it('records every migration as applied on the SQLite baseline', () => {
    const db = new Database(':memory:')
    try {
      db.exec(SQLITE_SCHEMA_SQL)
      runMigrations(db)
      const versions = (db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>)
        .map(row => Number(row.version))
      expect(versions).toEqual(MIGRATIONS.map(migration => migration.version).sort((left, right) => left - right))
    } finally {
      db.close()
    }
  })
})
