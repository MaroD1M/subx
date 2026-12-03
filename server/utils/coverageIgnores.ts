import { resolve } from 'path'
import { toUtcIsoString } from '~~/shared/time'
import { useDb } from './db'
import { episodeGroupKey } from './fileScan'
import { normalizeCoverageTargetLanguage } from './libraryCoverage'
import { isPathInside } from './pathSafety'
import type { CoverageFile, CoverageResult } from './libraryCoverage'

export interface CoverageIgnore {
  rootId: string
  targetLanguage: string
  path: string
  reason?: string
  source: string
  fileSize?: number
  fileMtime?: string
  createdAt?: string
  updatedAt?: string
}

export interface CoverageIgnoreInput {
  path: string
  reason?: string
  fileSize?: number | null
  fileMtime?: string | null
}

export function normalizeCoverageIgnorePath(value: unknown): string {
  const raw = String(value ?? '').trim().replaceAll('\\', '/')
  if (!raw) throw new Error('忽略路径不能为空')
  if (raw.startsWith('/') || /^[A-Za-z]:\//.test(raw)) throw new Error('忽略路径必须为相对路径')
  const segments: string[] = []
  for (const segment of raw.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') throw new Error('忽略路径不能包含上级目录')
    segments.push(segment)
  }
  const normalized = segments.join('/')
  if (!normalized) throw new Error('忽略路径不能为空')
  return normalized
}

export function validateCoverageIgnorePath(rootPath: string, value: unknown): string {
  const normalized = normalizeCoverageIgnorePath(value)
  const lexicalRoot = resolve(String(rootPath || ''))
  const target = resolve(lexicalRoot, normalized)
  if (!isPathInside(lexicalRoot, target)) throw new Error('忽略路径越权')
  return normalized
}

export function normalizeCoverageIgnoreLanguage(value: unknown): string {
  const language = String(value ?? '').trim()
  if (!language || language === '*') return '*'
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,34}$/.test(language)) {
    throw new Error('目标语言格式不合法')
  }
  const normalized = normalizeCoverageTargetLanguage(language)
  if (!normalized) throw new Error('目标语言格式不合法')
  return normalized
}

function rowToIgnore(row: any): CoverageIgnore {
  return {
    rootId: String(row.root_id),
    targetLanguage: normalizeCoverageIgnoreLanguage(row.target_language),
    path: normalizeCoverageIgnorePath(row.path),
    ...(row.reason ? { reason: String(row.reason) } : {}),
    source: String(row.source || 'manual'),
    ...(row.file_size == null ? {} : { fileSize: Number(row.file_size) }),
    ...(row.file_mtime ? { fileMtime: toUtcIsoString(row.file_mtime) } : {}),
    ...(row.created_at ? { createdAt: toUtcIsoString(row.created_at) } : {}),
    ...(row.updated_at ? { updatedAt: toUtcIsoString(row.updated_at) } : {})
  }
}

export function listCoverageIgnores(rootId: string, targetLanguage?: string): CoverageIgnore[] {
  const db = useDb()
  if (!db?.prepare) return []
  const language = targetLanguage ? normalizeCoverageIgnoreLanguage(targetLanguage) : ''
  try {
    const rows = db.prepare(`
      SELECT root_id, target_language, path, reason, source, file_size, file_mtime, created_at, updated_at
      FROM library_coverage_ignores
      WHERE root_id = ?
      ORDER BY path ASC, target_language ASC
    `).all(rootId) as any[]
    const items: CoverageIgnore[] = []
    for (const row of rows) {
      try {
        const record = rowToIgnore(row)
        if (!language || record.targetLanguage === '*' || record.targetLanguage === language) {
          items.push(record)
        }
      } catch {
        /* skip malformed legacy ignore rows individually */
      }
    }
    return items
  } catch {
    return []
  }
}

function ignorePriority(record: CoverageIgnore, targetLanguage: string) {
  if (record.targetLanguage === targetLanguage) return 2
  if (record.targetLanguage === '*') return 1
  return 0
}

export function loadCoverageIgnoreMap(rootId: string, targetLanguage: string): Map<string, CoverageIgnore> {
  const map = new Map<string, CoverageIgnore>()
  for (const record of listCoverageIgnores(rootId, targetLanguage)) {
    const key = record.path
    const current = map.get(key)
    if (!current) {
      map.set(key, record)
      continue
    }
    const currentPriority = ignorePriority(current, targetLanguage)
    const nextPriority = ignorePriority(record, targetLanguage)
    if (nextPriority > currentPriority) {
      map.set(key, record)
      continue
    }
    if (nextPriority === currentPriority) {
      const currentTime = Date.parse(current.updatedAt || current.createdAt || '') || 0
      const nextTime = Date.parse(record.updatedAt || record.createdAt || '') || 0
      if (nextTime >= currentTime) map.set(key, record)
    }
  }
  return map
}

export function upsertCoverageIgnores(
  rootId: string,
  targetLanguage: unknown,
  files: CoverageIgnoreInput[],
  options: { reason?: string, source?: string } = {}
): number {
  const db = useDb()
  if (!db?.prepare) return 0
  const language = normalizeCoverageIgnoreLanguage(targetLanguage)
  const source = String(options.source || 'manual').trim() || 'manual'
  const defaultReason = String(options.reason || '').trim()
  const normalizedFiles = files.map((file) => {
    const fileSize = file.fileSize == null ? null : Number(file.fileSize)
    return {
      path: normalizeCoverageIgnorePath(file.path),
      reason: String(file.reason ?? defaultReason).trim() || null,
      fileSize: fileSize !== null && Number.isFinite(fileSize) ? fileSize : null,
      fileMtime: file.fileMtime ? String(file.fileMtime) : null
    }
  })
  if (!normalizedFiles.length) return 0

  const statement = db.prepare(`
    INSERT INTO library_coverage_ignores (
      root_id, target_language, path, reason, source, file_size, file_mtime, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    ON CONFLICT(root_id, target_language, path) DO UPDATE SET
      reason=excluded.reason,
      source=excluded.source,
      file_size=excluded.file_size,
      file_mtime=excluded.file_mtime,
      updated_at=datetime('now')
  `)

  if (db.exec) db.exec('BEGIN')
  try {
    for (const file of normalizedFiles) {
      statement.run(rootId, language, file.path, file.reason, source, file.fileSize, file.fileMtime)
    }
    if (db.exec) db.exec('COMMIT')
  } catch (error) {
    if (db.exec) {
      try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
    }
    throw error
  }
  return normalizedFiles.length
}

export function removeCoverageIgnores(
  rootId: string,
  options: { targetLanguage?: string, paths?: string[], all?: boolean } = {}
): number {
  const db = useDb()
  if (!db?.prepare) return 0

  if (options.all) {
    if (options.targetLanguage !== undefined && String(options.targetLanguage).trim() !== '') {
      const language = normalizeCoverageIgnoreLanguage(options.targetLanguage)
      return Number(db.prepare('DELETE FROM library_coverage_ignores WHERE root_id = ? AND target_language = ?').run(rootId, language)?.changes || 0)
    }
    return Number(db.prepare('DELETE FROM library_coverage_ignores WHERE root_id = ?').run(rootId)?.changes || 0)
  }

  const paths = Array.from(new Set((options.paths || []).map(normalizeCoverageIgnorePath)))
  if (!paths.length) return 0
  const language = normalizeCoverageIgnoreLanguage(options.targetLanguage)
  const placeholders = paths.map(() => '?').join(', ')
  const result = db.prepare(`
    DELETE FROM library_coverage_ignores
    WHERE root_id = ? AND target_language = ? AND path IN (${placeholders})
  `).run(rootId, language, ...paths)
  return Number(result?.changes || 0)
}

export function clearCoverageIgnoresForRoot(rootId: string): number {
  try {
    const db = useDb()
    return Number(db.prepare('DELETE FROM library_coverage_ignores WHERE root_id = ?').run(rootId)?.changes || 0)
  } catch {
    return 0
  }
}

export function clearCoverageIgnoresForRoots(rootIds: Iterable<string>): number {
  let removed = 0
  for (const rootId of rootIds) {
    if (rootId) removed += clearCoverageIgnoresForRoot(String(rootId))
  }
  return removed
}

export function listCoverageIgnoreRootIds(): string[] {
  try {
    const db = useDb()
    const rows = db.prepare('SELECT DISTINCT root_id FROM library_coverage_ignores').all() as Array<{ root_id?: string }>
    return rows.map(row => String(row.root_id || '')).filter(Boolean)
  } catch {
    return []
  }
}

export function planCoverageIgnoreCleanup(
  previousRoots: Array<{ id?: string, path?: string, name?: string }>,
  nextRoots: Array<{ id?: string, path?: string, name?: string }>
) {
  const nextById = new Map(nextRoots.map(root => [String(root.id || ''), root]))
  const removedRootIds = new Set<string>()
  const pathChangedRootIds = new Set<string>()
  for (const previous of previousRoots) {
    const rootId = String(previous.id || '')
    if (!rootId) continue
    const next = nextById.get(rootId)
    if (!next) {
      removedRootIds.add(rootId)
      continue
    }
    if (String(previous.path || '') !== String(next.path || '')) {
      pathChangedRootIds.add(rootId)
    }
  }
  return {
    removedRootIds: Array.from(removedRootIds),
    pathChangedRootIds: Array.from(pathChangedRootIds)
  }
}

function summarizeFiles(files: CoverageFile[]): CoverageResult['summary'] {
  const summary = {
    total: files.length,
    done: 0,
    audio: 0,
    review: 0,
    processing: 0,
    failed: 0,
    missing: 0,
    ignored: 0
  }
  for (const file of files) summary[file.status] += 1
  return summary
}

function applyIgnore(file: CoverageFile, ignores: Map<string, CoverageIgnore>): CoverageFile {
  const episodeKey = file.episodeKey || episodeGroupKey(file.path) || undefined
  const ignore = ignores.get(file.path)
  if (ignore && file.status === 'missing') {
    return {
      ...file,
      status: 'ignored',
      ignored: true,
      ...(ignore.reason ? { ignoreReason: ignore.reason } : {}),
      ...(ignore.updatedAt || ignore.createdAt ? { ignoredAt: ignore.updatedAt || ignore.createdAt } : {}),
      ...(episodeKey ? { episodeKey } : {})
    }
  }
  return episodeKey ? { ...file, episodeKey } : file
}

export function overlayCoverageIgnores(result: CoverageResult): CoverageResult {
  const ignores = loadCoverageIgnoreMap(result.rootId, result.targetLanguage)
  const files = result.files.map(file => applyIgnore(file, ignores))
  const series = result.series.map(group => ({
    ...group,
    files: group.files.map(file => applyIgnore(file, ignores))
  }))
  return { ...result, files, series, summary: summarizeFiles(files) }
}
