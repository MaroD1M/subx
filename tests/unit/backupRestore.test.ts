import { afterEach, describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import { tmpdir } from 'os'

const roots: string[] = []
const projectRoot = resolve(process.cwd())

function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'subx-backup-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('SQLite backup and restore scripts', () => {
  it('backs up and restores the database, secret and manifest', () => {
    const root = makeRoot()
    const dbDir = join(root, 'data')
    const dbPath = join(dbDir, 'subx.db')
    const outRoot = join(root, 'backups')
    mkdirSync(join(dbDir, 'logs'), { recursive: true })

    const db = new Database(dbPath)
    db.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY);
      CREATE TABLE tasks (task_id TEXT PRIMARY KEY, note TEXT);
    `)
    db.prepare('INSERT INTO schema_migrations (version) VALUES (25)').run()
    db.prepare("INSERT INTO tasks (task_id, note) VALUES ('keep', 'original')").run()
    db.close()
    writeFileSync(join(dbDir, '.secret'), 'local-secret', 'utf-8')
    writeFileSync(join(dbDir, 'logs', 'task.log'), 'task log', 'utf-8')

    execFileSync(process.execPath, ['scripts/backup-sqlite.mjs', '--out', outRoot], {
      cwd: projectRoot,
      env: { ...process.env, DB_PATH: dbPath },
      stdio: 'pipe'
    })

    const backupName = readdirSync(outRoot).find(name => name.startsWith('subx-'))
    expect(backupName).toBeTruthy()
    const backupDir = join(outRoot, backupName!)
    const manifest = JSON.parse(readFileSync(join(backupDir, 'manifest.json'), 'utf-8'))
    expect(manifest).toMatchObject({ schemaVersion: 25, includesSecret: true, includesLogs: true })
    expect(readFileSync(join(backupDir, '.secret'), 'utf-8')).toBe('local-secret')
    expect(existsSync(join(backupDir, 'logs', 'task.log'))).toBe(true)

    const changed = new Database(dbPath)
    changed.prepare("DELETE FROM tasks WHERE task_id = 'keep'").run()
    changed.prepare("INSERT INTO tasks (task_id, note) VALUES ('changed', 'after')").run()
    changed.close()

    execFileSync(process.execPath, ['scripts/restore-sqlite.mjs', backupDir], {
      cwd: projectRoot,
      env: { ...process.env, DB_PATH: dbPath },
      stdio: 'pipe'
    })

    const restored = new Database(dbPath, { readonly: true })
    const rows = restored.prepare('SELECT task_id, note FROM tasks ORDER BY task_id').all() as Array<{ task_id: string, note: string }>
    expect(rows).toEqual([{ task_id: 'keep', note: 'original' }])
    restored.close()
    expect(readFileSync(join(dbDir, '.secret'), 'utf-8')).toBe('local-secret')
  })
})
