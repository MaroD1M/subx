import { basename, dirname, join, relative, resolve } from 'path'
import { readdir, stat } from 'fs/promises'
import { toUtcIsoString } from '~~/shared/time'
import { ConfigService } from './config'
import { useDb } from './db'
import { episodeGroupKey, scanMediaFolder } from './fileScan'
import { normalizeCoverageIgnorePath, overlayCoverageIgnores } from './coverageIgnores'
import { logger } from './logger'
import { getMediaRoot } from './mediaRoots'
import { seriesKeyFromPath } from './series'
import { VideoService } from './video'

export type CoverageStatus = 'done' | 'review' | 'processing' | 'failed' | 'missing' | 'ignored'
export type CoverageSubtitleSource = 'sidecar' | 'embedded'

export interface CoverageFile {
  path: string
  name: string
  rootId: string
  seriesKey: string
  seriesTitle: string
  status: CoverageStatus
  targetLanguage: string
  taskId?: string
  taskStatus?: string
  subtitlePath?: string
  subtitleSource?: CoverageSubtitleSource
  matchedLanguage?: string
  embeddedTrackTitle?: string
  mtime?: string
  updatedAt?: string
  ignored?: boolean
  ignoreReason?: string
  ignoredAt?: string
  episodeKey?: string
}

export interface CoverageResult {
  rootId: string
  rootName: string
  targetLanguage: string
  scanned: number
  truncated: boolean
  cachedAt: string
  hasCache?: boolean
  warnings?: string[]
  summary: { total: number, done: number, review: number, processing: number, failed: number, missing: number, ignored: number }
  series: Array<{ seriesKey: string, seriesTitle: string, files: CoverageFile[] }>
  files: CoverageFile[]
}

interface CoverageTaskRow {
  task_id?: string | null
  file_path?: string | null
  root_id?: string | null
  target_lang?: string | null
  status?: string | null
  output_path?: string | null
  source_type?: string | null
  created_at?: string | null
  updated_at?: string | null
}

interface CoverageIndexRow {
  path?: string | null
  status?: string | null
  task_id?: string | null
  task_status?: string | null
  subtitle_path?: string | null
  subtitle_source?: string | null
  matched_language?: string | null
  embedded_track_title?: string | null
  file_mtime?: string | null
  scanned_at?: string | null
}

interface CoverageCacheEntry {
  cachedAt: number
  result: CoverageResult
}

const COVERAGE_CACHE_TTL_MS = 60_000
const coverageCache = new Map<string, CoverageCacheEntry>()

export type CoveragePersistTarget = 'index' | 'snapshot'

export interface CoveragePersistResult {
  ok: boolean
  error?: string
}

interface CoveragePersistenceRecord {
  rootId: string
  targetLanguage: string
  lastSuccessAt: string | null
  lastErrorAt: string | null
  lastError: string | null
  lastErrorTarget: CoveragePersistTarget | null
  lastErrorTargets: CoveragePersistTarget[]
  lastOutcome: 'success' | 'failure'
}

export interface CoveragePersistenceRecordView {
  root: string
  language: string
  lastSuccessAt: string | null
  lastErrorAt: string | null
  lastError: string | null
  lastErrorTargets: CoveragePersistTarget[]
  lastOutcome: 'success' | 'failure'
}

export interface CoveragePersistenceStatus {
  lastSuccessAt: string | null
  lastErrorAt: string | null
  lastError: string | null
  root: string | null
  language: string | null
  records: CoveragePersistenceRecordView[]
}

const coveragePersistenceState = new Map<string, CoveragePersistenceRecord>()
let coveragePersistenceLoaded = false

const COVERAGE_PERSIST_WARNINGS: Record<CoveragePersistTarget, string> = {
  index: '覆盖索引写入失败，页面可能显示旧数据',
  snapshot: '覆盖快照写入失败，页面可能显示旧数据'
}

function coveragePersistenceKey(rootId: string, targetLanguage: string) {
  const language = normalizeCoverageTargetLanguage(targetLanguage) || String(targetLanguage || '')
  return `${String(rootId || '')}\u0000${language}`
}

function parsePersistTargets(value: unknown): CoveragePersistTarget[] {
  try {
    const parsed = JSON.parse(String(value || '[]'))
    return Array.isArray(parsed)
      ? parsed.filter((item): item is CoveragePersistTarget => item === 'index' || item === 'snapshot')
      : []
  } catch {
    return []
  }
}

function rowToCoveragePersistence(row: any): CoveragePersistenceRecord {
  const targets = parsePersistTargets(row?.last_error_targets)
  return {
    rootId: String(row?.root_id || ''),
    targetLanguage: String(row?.target_language || ''),
    lastSuccessAt: row?.last_success_at ? String(row.last_success_at) : null,
    lastErrorAt: row?.last_error_at ? String(row.last_error_at) : null,
    lastError: row?.last_error ? String(row.last_error) : null,
    lastErrorTarget: targets[0] || null,
    lastErrorTargets: targets,
    lastOutcome: String(row?.last_outcome || '') === 'failure' ? 'failure' : 'success'
  }
}

function loadCoveragePersistenceRecord(rootId: string, targetLanguage: string): CoveragePersistenceRecord | undefined {
  try {
    const row = useDb().prepare(`
      SELECT root_id, target_language, last_success_at, last_error_at, last_error, last_error_targets, last_outcome
      FROM coverage_persist_state WHERE root_id = ? AND target_language = ?
    `).get(String(rootId || ''), targetLanguage) as any
    return row ? rowToCoveragePersistence(row) : undefined
  } catch {
    return undefined
  }
}

function ensureCoveragePersistenceLoaded() {
  if (coveragePersistenceLoaded) return
  coveragePersistenceLoaded = true
  try {
    const rows = useDb().prepare(`
      SELECT root_id, target_language, last_success_at, last_error_at, last_error, last_error_targets, last_outcome
      FROM coverage_persist_state
    `).all() as any[]
    for (const row of rows) {
      const record = rowToCoveragePersistence(row)
      coveragePersistenceState.set(coveragePersistenceKey(record.rootId, record.targetLanguage), record)
    }
  } catch {
    /* table may not exist on a very old database before migrations */
  }
}

function persistCoveragePersistenceRecord(record: CoveragePersistenceRecord) {
  try {
    useDb().prepare(`
      INSERT INTO coverage_persist_state (
        root_id, target_language, last_success_at, last_error_at, last_error, last_error_targets, last_outcome, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(root_id, target_language) DO UPDATE SET
        last_success_at=excluded.last_success_at,
        last_error_at=excluded.last_error_at,
        last_error=excluded.last_error,
        last_error_targets=excluded.last_error_targets,
        last_outcome=excluded.last_outcome,
        updated_at=datetime('now')
    `).run(
      record.rootId,
      record.targetLanguage,
      record.lastSuccessAt,
      record.lastErrorAt,
      record.lastError,
      JSON.stringify(record.lastErrorTargets),
      record.lastOutcome
    )
  } catch (error) {
    logger.warn({ err: error, event: 'coverage.persist.state.failed', rootId: record.rootId, targetLanguage: record.targetLanguage }, 'coverage persistence state write failed')
  }
}

function persistErrorMessage(error: unknown) {
  const message = (error as any)?.message || String(error ?? '')
  return String(message).replace(/\s+/g, ' ').trim().slice(0, 300) || 'unknown error'
}

function timestampOf(value: string | null | undefined) {
  if (!value) return 0
  const parsed = new Date(value).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

function coveragePersistenceWarningsFor(record: CoveragePersistenceRecord | undefined) {
  if (!record || record.lastOutcome !== 'failure') return []
  const targets = record.lastErrorTargets.length
    ? record.lastErrorTargets
    : (record.lastErrorTarget ? [record.lastErrorTarget] : [])
  return Array.from(new Set(targets.map(target => COVERAGE_PERSIST_WARNINGS[target])))
}

function recordCoveragePersistenceOutcome(
  rootId: string,
  targetLanguage: string,
  attempts: Array<{ target: CoveragePersistTarget, result: CoveragePersistResult }>
) {
  if (!attempts.length) return []
  const key = coveragePersistenceKey(rootId, targetLanguage)
  ensureCoveragePersistenceLoaded()
  const previous = coveragePersistenceState.get(key) || loadCoveragePersistenceRecord(rootId, normalizeCoverageTargetLanguage(targetLanguage) || String(targetLanguage || ''))
  const failures = attempts.filter(attempt => !attempt.result.ok)
  const anySuccess = attempts.some(attempt => attempt.result.ok)
  const now = new Date().toISOString()
  const language = normalizeCoverageTargetLanguage(targetLanguage) || String(targetLanguage || '')

  const record: CoveragePersistenceRecord = {
    rootId: String(rootId || ''),
    targetLanguage: language,
    lastSuccessAt: anySuccess ? now : (previous?.lastSuccessAt ?? null),
    lastErrorAt: failures.length ? now : (previous?.lastErrorAt ?? null),
    lastError: failures.length
      ? failures
          .map(failure => `${failure.target}: ${failure.result.error || 'unknown error'}`)
          .join('; ')
      : (previous?.lastError ?? null),
    lastErrorTarget: failures.length ? failures[0]!.target : (previous?.lastErrorTarget ?? null),
    lastErrorTargets: failures.length
      ? failures.map(failure => failure.target)
      : (previous?.lastErrorTargets ?? []),
    lastOutcome: failures.length ? 'failure' : 'success'
  }
  coveragePersistenceState.set(key, record)
  persistCoveragePersistenceRecord(record)
  return coveragePersistenceWarningsFor(record)
}

export function getCoveragePersistenceWarnings(rootId: string, targetLanguage: string): string[] {
  ensureCoveragePersistenceLoaded()
  const language = normalizeCoverageTargetLanguage(targetLanguage) || String(targetLanguage || '')
  const record = coveragePersistenceState.get(coveragePersistenceKey(rootId, language))
  return coveragePersistenceWarningsFor(record)
}

export function getCoveragePersistenceStatus(): CoveragePersistenceStatus | null {
  ensureCoveragePersistenceLoaded()
  let latest: CoveragePersistenceRecord | undefined
  for (const record of coveragePersistenceState.values()) {
    if (!latest) {
      latest = record
      continue
    }
    const latestTime = Math.max(timestampOf(latest.lastErrorAt), timestampOf(latest.lastSuccessAt))
    const recordTime = Math.max(timestampOf(record.lastErrorAt), timestampOf(record.lastSuccessAt))
    if (recordTime > latestTime) latest = record
    else if (
      recordTime === latestTime
      && record.lastOutcome === 'failure'
      && latest.lastOutcome !== 'failure'
    ) {
      latest = record
    }
  }
  if (!latest) return null
  const records = Array.from(coveragePersistenceState.values())
    .sort((a, b) => Math.max(timestampOf(b.lastErrorAt), timestampOf(b.lastSuccessAt)) - Math.max(timestampOf(a.lastErrorAt), timestampOf(a.lastSuccessAt)))
    .map(record => ({
      root: record.rootId,
      language: record.targetLanguage,
      lastSuccessAt: record.lastSuccessAt,
      lastErrorAt: record.lastErrorAt,
      lastError: record.lastError,
      lastErrorTargets: record.lastErrorTargets,
      lastOutcome: record.lastOutcome
    }))
  return {
    lastSuccessAt: latest.lastSuccessAt,
    lastErrorAt: latest.lastErrorAt,
    lastError: latest.lastError,
    root: latest.rootId || null,
    language: latest.targetLanguage || null,
    records
  }
}

export function resetCoveragePersistenceMemoryForTests() {
  coveragePersistenceState.clear()
  coveragePersistenceLoaded = false
}

export function clearCoveragePersistenceState() {
  coveragePersistenceState.clear()
  coveragePersistenceLoaded = true
  try {
    useDb().prepare('DELETE FROM coverage_persist_state').run()
  } catch {
    /* table may not exist on a very old database */
  }
}

const EMBEDDED_CACHE_TTL_MS = 10 * 60_000
const EMBEDDED_PROBE_CONCURRENCY = 3
const SIDECAR_EXTENSIONS = ['srt', 'ass', 'ssa', 'vtt']

interface EmbeddedCacheEntry {
  size: number
  mtimeMs: number
  expiresAt: number
  match: EmbeddedTrackMatch | null
}

interface EmbeddedTrackMatch {
  language: string
  title: string
}

interface SubtitleSidecarMatch {
  path: string
  language?: string
}

const embeddedSubtitleCache = new Map<string, EmbeddedCacheEntry>()

export const languageAliases: Record<string, string> = {
  zh: 'zh-CN',
  zho: 'zh-CN',
  chi: 'zh-CN',
  cmn: 'zh-CN',
  'zh-cn': 'zh-CN',
  'zh_cn': 'zh-CN',
  'zh-hans': 'zh-CN',
  'zh-hans-cn': 'zh-CN',
  chs: 'zh-CN',
  simplified: 'zh-CN',
  '简体': 'zh-CN',
  '简中': 'zh-CN',
  'zh-tw': 'zh-TW',
  'zh_hk': 'zh-TW',
  'zh-hk': 'zh-TW',
  'zh-hant': 'zh-TW',
  'zh-hant-tw': 'zh-TW',
  cht: 'zh-TW',
  traditional: 'zh-TW',
  '繁体': 'zh-TW',
  '繁體': 'zh-TW',
  '繁中': 'zh-TW',
  en: 'en',
  eng: 'en',
  english: 'en',
  ja: 'ja',
  jpn: 'ja',
  japanese: 'ja',
  ko: 'ko',
  kor: 'ko',
  korean: 'ko',
  fr: 'fr',
  fra: 'fr',
  fre: 'fr',
  french: 'fr',
  de: 'de',
  deu: 'de',
  ger: 'de',
  german: 'de',
  es: 'es',
  spa: 'es',
  spanish: 'es',
  it: 'it',
  ita: 'it',
  italian: 'it',
  pt: 'pt',
  por: 'pt',
  portuguese: 'pt',
  ru: 'ru',
  rus: 'ru',
  russian: 'ru',
  th: 'th',
  tha: 'th',
  thai: 'th',
  ar: 'ar',
  ara: 'ar',
  arabic: 'ar'
}

function normalizeLanguageToken(value: string | null | undefined) {
  return String(value || '').trim().toLowerCase().replaceAll('_', '-')
}

export function isValidCoverageLanguage(value: unknown): boolean {
  const raw = String(value ?? '').trim()
  return !raw || /^[A-Za-z0-9][A-Za-z0-9_-]{0,34}$/.test(raw)
}

export function normalizeCoverageTargetLanguage(
  language?: string | null,
  fallback?: string | null
): string {
  const raw = String(language ?? '').trim()
  const value = raw || String(fallback ?? '').trim()
  if (!value) return ''
  return (normalizeCoverageLanguage(value) || normalizeLanguageToken(value)).trim()
}

export function normalizeCoverageLanguage(
  language?: string | null,
  title?: string | null
): string {
  const languageToken = normalizeLanguageToken(language)
  const titleToken = normalizeLanguageToken(title)
  const combined = `${languageToken} ${titleToken}`.trim()
  if (!combined) return ''

  if (/(?:^|[^a-z])(?:zh-tw|zh-hk|zh-hant|cht|traditional)(?:[^a-z]|$)|繁体|繁體|繁中/.test(combined)) {
    return 'zh-TW'
  }
  if (/(?:^|[^a-z])(?:zh-cn|zh-hans|chs|simplified)(?:[^a-z]|$)|简体|簡體|简中/.test(combined)) {
    return 'zh-CN'
  }

  for (const candidate of [languageToken, titleToken]) {
    if (!candidate) continue
    const direct = languageAliases[candidate]
    if (direct) return direct
    const word = candidate.split(/[\s[\](){}]+/).find(part => languageAliases[part])
    if (word) return languageAliases[word]!
  }
  return ''
}

function sidecarAliases(targetLanguage: string) {
  const normalized = normalizeCoverageLanguage(targetLanguage)
  const requested = normalizeLanguageToken(targetLanguage)
  const target = normalized || requested
  const aliases = new Set<string>()
  if (target) aliases.add(target.toLowerCase())
  if (requested) aliases.add(requested)

  for (const [alias, canonical] of Object.entries(languageAliases)) {
    if (canonical === normalized && canonical) {
      aliases.add(alias.toLowerCase())
    }
  }

  for (const alias of [...aliases]) {
    aliases.add(alias.replaceAll('_', '-'))
    aliases.add(alias.replaceAll('-', '_'))
  }
  return aliases
}

function sidecarExtensionPriority(extension: string) {
  const index = SIDECAR_EXTENSIONS.indexOf(extension.toLowerCase())
  return index === -1 ? SIDECAR_EXTENSIONS.length : index
}

const PROCESSING_STATUSES = new Set([
  'queued',
  'probing',
  'extracting',
  'extracting_audio',
  'transcribing',
  'ocr',
  'parsing',
  'translating',
  'exporting',
  'paused'
])

const FAILED_STATUSES = new Set(['error', 'cancelled'])

const GENERIC_PARENT_NAMES = /^(?:media|video|videos|movie|movies|tv|shows?|anime|series)$/i
const SEASON_DIRECTORY_NAME = /^(?:season\s*\d{1,3}|s\d{1,3}|第\s*\d{1,3}\s*季)$/i

function normalizePath(value: string) {
  return String(value || '')
    .replaceAll('\\', '/')
    .replace(/\/+/g, '/')
    .replace(/^\.\/+/, '')
    .trim()
}

function splitFilePath(filePath: string) {
  const normalized = normalizePath(filePath)
  const slash = normalized.lastIndexOf('/')
  const directory = slash >= 0 ? normalized.slice(0, slash) : ''
  const fileName = slash >= 0 ? normalized.slice(slash + 1) : normalized
  const stem = fileName.replace(/\.[^.]+$/, '')
  return { directory, fileName, stem }
}

function cleanSeriesStem(stem: string) {
  const cleaned = String(stem || '')
    .replace(/(?:^|[._\-\s[\]()（【])S\d{1,2}\s*[._ -]?\s*E\d{1,4}(?=$|[._\-\s[\]()）】])/gi, ' ')
    .replace(/(?:^|[._\-\s[\]()（【])EP?\s*\d{1,4}(?=$|[._\-\s[\]()）】])/gi, ' ')
    .replace(/第\s*\d{1,5}\s*[集话話期]/g, ' ')
    .replace(/[[(（【]\s*[\])）】]/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || String(stem || '').trim()
}

function humanizeName(value: string) {
  return String(value || '')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function deriveSeriesKey(filePath: string, rootId?: string): string {
  const key = seriesKeyFromPath(filePath, rootId)
  if (key) return key
  const { directory, stem } = splitFilePath(filePath)
  const seriesStem = cleanSeriesStem(stem)
  return [directory.toLowerCase(), seriesStem.toLowerCase()].filter(Boolean).join('::')
}

export function deriveSeriesTitle(filePath: string): string {
  const { directory, stem } = splitFilePath(filePath)
  const parts = directory.split('/').filter(Boolean)
  let parent = parts[parts.length - 1] || ''
  if (SEASON_DIRECTORY_NAME.test(parent)) {
    parent = parts[parts.length - 2] || ''
  }
  if (parent && !GENERIC_PARENT_NAMES.test(parent)) {
    return humanizeName(parent) || cleanSeriesStem(stem) || stem
  }
  return cleanSeriesStem(stem) || humanizeName(stem)
}

export function deriveSeriesLabel(filePath: string): string {
  return deriveSeriesTitle(filePath)
}

export function deriveCoverageStatus(
  task: string | { status?: string | null } | null | undefined,
  subtitleExists: boolean
): CoverageStatus {
  if (!task) return subtitleExists ? 'done' : 'missing'
  const status = String(typeof task === 'string' ? task : task.status || '').trim().toLowerCase()
  if (!status) return subtitleExists ? 'done' : 'missing'
  if (status === 'review') return 'review'
  if (status === 'done') return subtitleExists ? 'done' : 'missing'
  if (PROCESSING_STATUSES.has(status)) return 'processing'
  if (FAILED_STATUSES.has(status)) return 'failed'
  return subtitleExists ? 'done' : 'missing'
}

function summarizeFiles(files: CoverageFile[]): CoverageResult['summary'] {
  const summary = {
    total: files.length,
    done: 0,
    review: 0,
    processing: 0,
    failed: 0,
    missing: 0,
    ignored: 0
  }
  for (const file of files) summary[file.status] += 1
  return summary
}

function groupFiles(files: CoverageFile[]): CoverageResult['series'] {
  const seriesMap = new Map<string, { seriesKey: string, seriesTitle: string, files: CoverageFile[] }>()
  for (const file of files) {
    let group = seriesMap.get(file.seriesKey)
    if (!group) {
      group = { seriesKey: file.seriesKey, seriesTitle: file.seriesTitle, files: [] }
      seriesMap.set(file.seriesKey, group)
    }
    group.files.push(file)
  }

  const series = Array.from(seriesMap.values())
    .sort((a, b) => (
      a.seriesTitle.localeCompare(b.seriesTitle, 'zh-CN')
      || a.seriesKey.localeCompare(b.seriesKey, 'zh-CN')
    ))
  for (const group of series) {
    group.files.sort((a, b) => a.path.localeCompare(b.path, 'zh-CN'))
  }
  return series
}

function persistCoverageIndex(result: CoverageResult): CoveragePersistResult {
  try {
    const db = useDb()
    if (!db?.prepare || !db?.exec) {
      const error = 'database unavailable'
      logger.warn({
        event: 'coverage.persist.failed',
        target: 'index',
        rootId: result.rootId,
        targetLanguage: result.targetLanguage,
        error
      }, 'coverage index persistence failed')
      return { ok: false, error }
    }
    const scannedAt = new Date().toISOString()
    db.exec('BEGIN')
    try {
      db.prepare('DELETE FROM library_coverage_index WHERE root_id = ? AND target_language = ?').run(result.rootId, result.targetLanguage)
      const stmt = db.prepare(`
        INSERT INTO library_coverage_index (
          root_id, target_language, path, status, task_id, task_status, subtitle_path,
          subtitle_source, matched_language, embedded_track_title, file_mtime, scanned_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(root_id, target_language, path) DO UPDATE SET
          status=excluded.status, task_id=excluded.task_id, task_status=excluded.task_status,
          subtitle_path=excluded.subtitle_path, subtitle_source=excluded.subtitle_source,
          matched_language=excluded.matched_language, embedded_track_title=excluded.embedded_track_title,
          file_mtime=excluded.file_mtime, scanned_at=excluded.scanned_at
      `)
      for (const file of result.files) {
        stmt.run(
          result.rootId,
          result.targetLanguage,
          file.path,
          file.status,
          file.taskId || null,
          file.taskStatus || null,
          file.subtitlePath || null,
          file.subtitleSource || null,
          file.matchedLanguage || null,
          file.embeddedTrackTitle || null,
          file.mtime || null,
          scannedAt
        )
      }
      db.exec('COMMIT')
      return { ok: true }
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore rollback failure */ }
      throw error
    }
  } catch (error) {
    const summary = persistErrorMessage(error)
    logger.warn({
      event: 'coverage.persist.failed',
      target: 'index',
      rootId: result.rootId,
      targetLanguage: result.targetLanguage,
      error: summary
    }, 'coverage index persistence failed')
    return { ok: false, error: summary }
  }
}

export function persistCoverageSnapshot(result: CoverageResult, includeEmbedded: boolean): CoveragePersistResult {
  try {
    const db = useDb()
    if (!db?.prepare) {
      const error = 'database unavailable'
      logger.warn({
        event: 'coverage.persist.failed',
        target: 'snapshot',
        rootId: result.rootId,
        targetLanguage: result.targetLanguage,
        error
      }, 'coverage snapshot persistence failed')
      return { ok: false, error }
    }
    const targetLanguage = normalizeCoverageTargetLanguage(result.targetLanguage) || result.targetLanguage
    db.prepare(`
      INSERT INTO coverage_snapshots (
        root_id, target_language, include_embedded, scanned_at, truncated, result_json
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(root_id, target_language, include_embedded) DO UPDATE SET
        scanned_at=excluded.scanned_at, truncated=excluded.truncated, result_json=excluded.result_json
    `).run(
      result.rootId,
      targetLanguage,
      includeEmbedded ? 1 : 0,
      new Date().toISOString(),
      result.truncated ? 1 : 0,
      JSON.stringify(result)
    )
    return { ok: true }
  } catch (error) {
    const summary = persistErrorMessage(error)
    logger.warn({
      event: 'coverage.persist.failed',
      target: 'snapshot',
      rootId: result.rootId,
      targetLanguage: result.targetLanguage,
      error: summary
    }, 'coverage snapshot persistence failed')
    return { ok: false, error: summary }
  }
}

export function readCoverageSnapshot(
  rootId: string,
  targetLanguage: string,
  includeEmbedded: boolean
): CoverageResult | null {
  try {
    const db = useDb()
    if (!db?.prepare) return null
    const language = normalizeCoverageTargetLanguage(targetLanguage) || targetLanguage
    const row = db.prepare(`
      SELECT result_json, scanned_at, truncated
      FROM coverage_snapshots
      WHERE root_id = ? AND target_language = ? AND include_embedded = ?
    `).get(rootId, language, includeEmbedded ? 1 : 0) as any
    if (!row?.result_json) return null
    const parsed = JSON.parse(String(row.result_json))
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.files) || !Array.isArray(parsed.series)) return null
    const result = parsed as CoverageResult
    return {
      ...result,
      cachedAt: toUtcIsoString(row.scanned_at) || result.cachedAt,
      truncated: row.truncated == null ? Boolean(result.truncated) : Boolean(row.truncated)
    }
  } catch {
    return null
  }
}

function loadCoverageIndexRows(rootId: string, targetLanguage: string): CoverageIndexRow[] {
  try {
    const db = useDb()
    if (!db?.prepare) return []
    return db.prepare(`
      SELECT path, status, task_id, task_status, subtitle_path, subtitle_source,
        matched_language, embedded_track_title, file_mtime, scanned_at
      FROM library_coverage_index
      WHERE root_id = ? AND target_language = ?
    `).all(rootId, targetLanguage) as CoverageIndexRow[]
  } catch {
    return []
  }
}

function applyCoverageTaskState(file: CoverageFile, row: CoverageIndexRow): CoverageFile {
  const taskId = row.task_id ? String(row.task_id) : undefined
  const taskStatus = row.task_status ? String(row.task_status) : undefined
  if (!taskId && !taskStatus) return file

  // Subtitle presence must come from the variant-specific snapshot. The
  // shared index may have been written by the other includeEmbedded variant.
  const subtitleExists = Boolean(file.subtitlePath || file.subtitleSource)
  const status = deriveCoverageStatus(taskStatus ? { status: taskStatus } : null, subtitleExists)
  return { ...file, status, taskId, taskStatus }
}

export function overlayCoverageIndex(result: CoverageResult): CoverageResult {
  const rows = loadCoverageIndexRows(result.rootId, result.targetLanguage)
  if (!rows.length) return overlayCoverageIgnores(result)

  const rowsByPath = new Map<string, CoverageIndexRow>()
  for (const row of rows) {
    if (!row?.path) continue
    rowsByPath.set(normalizePath(String(row.path)), row)
  }

  const patch = (file: CoverageFile) => {
    const row = rowsByPath.get(normalizePath(file.path))
    if (!row) return file
    return applyCoverageTaskState(file, row)
  }

  const files = result.files.map(patch)
  const series = result.series.map(group => ({ ...group, files: group.files.map(patch) }))
  return overlayCoverageIgnores({ ...result, files, series, summary: summarizeFiles(files) })
}

async function resolveCoverageOptions(options: {
  targetLanguage?: string
  includeEmbedded?: boolean
}) {
  const requestedLanguage = String(options.targetLanguage || '').trim()
  const configuredLanguage = String((await ConfigService.getConfig()).targetLanguage || 'zh-CN').trim()
  const targetLanguage = normalizeCoverageTargetLanguage(requestedLanguage || configuredLanguage, 'zh-CN') || 'zh-CN'
  return {
    targetLanguage,
    includeEmbedded: options.includeEmbedded !== false
  }
}

function coverageCacheKey(rootId: string, targetLanguage: string, includeEmbedded: boolean) {
  return `${rootId}\u0000${targetLanguage}\u0000${includeEmbedded ? '1' : '0'}`
}

function clearCoverageCacheFor(rootId: string, targetLanguage: string) {
  const prefix = `${rootId}\u0000${targetLanguage}\u0000`
  for (const key of coverageCache.keys()) {
    if (key.startsWith(prefix)) coverageCache.delete(key)
  }
}

function normalizeTaskSubtitlePath(rootPath: string, outputPath: unknown): string {
  const raw = String(outputPath || '').trim()
  if (!raw) return ''
  if (!rootPath) return normalizePath(raw)
  const relativePath = relative(resolve(rootPath), resolve(rootPath, raw)).replaceAll('\\', '/')
  if (!relativePath || relativePath.startsWith('..')) return normalizePath(raw)
  return normalizePath(relativePath)
}

function taskCoverageState(task: CoverageTaskRow, rootPath: string) {
  const taskStatus = String(task.status || '').trim().toLowerCase()
  const terminal = taskStatus === 'done' || taskStatus === 'review'
  const subtitlePath = terminal ? normalizeTaskSubtitlePath(rootPath, task.output_path) : ''
  const subtitleSource = subtitlePath ? 'sidecar' : ''
  return {
    taskStatus,
    subtitlePath,
    subtitleSource,
    status: deriveCoverageStatus(taskStatus ? { status: taskStatus } : null, Boolean(subtitlePath))
  }
}

function upsertCoverageTaskIndex(db: any, task: CoverageTaskRow, rootId: string, language: string, rootPath: string) {
  if (!task.task_id || !task.file_path) return null
  const state = taskCoverageState(task, rootPath)
  db.prepare(`
    INSERT INTO library_coverage_index (
      root_id, target_language, path, status, task_id, task_status, subtitle_path,
      subtitle_source, matched_language, embedded_track_title, file_mtime, scanned_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(root_id, target_language, path) DO UPDATE SET
      status=excluded.status,
      task_id=excluded.task_id,
      task_status=excluded.task_status,
      subtitle_path=COALESCE(excluded.subtitle_path, library_coverage_index.subtitle_path),
      subtitle_source=COALESCE(excluded.subtitle_source, library_coverage_index.subtitle_source),
      scanned_at=excluded.scanned_at
  `).run(
    rootId,
    language,
    normalizePath(String(task.file_path)),
    state.status,
    String(task.task_id),
    state.taskStatus,
    state.subtitlePath || null,
    state.subtitleSource || null,
    null,
    null,
    null,
    new Date().toISOString()
  )
  return state
}

function applyTaskStateToSnapshots(
  db: any,
  rootId: string,
  language: string,
  filePath: string,
  task: CoverageTaskRow,
  state: ReturnType<typeof taskCoverageState>
) {
  let rows: Array<{ include_embedded?: number | string | null, result_json?: string | null }> = []
  try {
    rows = db.prepare(`
      SELECT include_embedded, result_json FROM coverage_snapshots
      WHERE root_id = ? AND target_language = ?
    `).all(rootId, language) as typeof rows
  } catch {
    return
  }
  const normalizedPath = normalizePath(filePath)
  for (const row of rows) {
    if (!row?.result_json) continue
    try {
      const parsed = JSON.parse(String(row.result_json))
      if (!parsed || !Array.isArray(parsed.files)) continue
      let changed = false
      const files = parsed.files.map((file: CoverageFile) => {
        if (normalizePath(file.path) !== normalizedPath) return file
        changed = true
        const taskStatus = String(task.status || '')
        return {
          ...file,
          status: state.status,
          taskId: String(task.task_id || ''),
          taskStatus,
          ...(state.subtitlePath ? { subtitlePath: state.subtitlePath, subtitleSource: 'sidecar' as const } : {})
        }
      })
      if (!changed) continue
      const series = groupFiles(files)
      const result = {
        ...parsed,
        files,
        series,
        summary: summarizeFiles(files)
      }
      db.prepare(`
        UPDATE coverage_snapshots SET result_json = ?
        WHERE root_id = ? AND target_language = ? AND include_embedded = ?
      `).run(JSON.stringify(result), rootId, language, Number(row.include_embedded ? 1 : 0))
    } catch {
      /* skip malformed snapshot rows */
    }
  }
}

function syncLatestTasksToIndex(db: any, rootId: string, language: string, latest: Map<string, CoverageTaskRow>, rootPath: string) {
  const currentRows = loadCoverageIndexRows(rootId, language)
  const rowsByPath = new Map<string, CoverageIndexRow>()
  for (const row of currentRows) {
    if (row?.path) rowsByPath.set(normalizePath(String(row.path)), row)
  }
  for (const task of latest.values()) {
    if (!task?.file_path) continue
    const row = rowsByPath.get(normalizePath(task.file_path))
    const taskStatus = String(task.status || '')
    const state = taskCoverageState(task, rootPath)
    const stale = !row
      || String(row.task_id || '') !== String(task.task_id || '')
      || String(row.task_status || '') !== taskStatus
      || String(row.status || '') !== state.status
    if (stale) upsertCoverageTaskIndex(db, task, rootId, language, rootPath)
  }
}

async function resolveCoverageRootPath(rootId: string): Promise<string> {
  try {
    return String((await getMediaRoot(rootId)).path || '')
  } catch {
    return ''
  }
}

export async function updateCoverageIndexForTask(taskId: string) {
  try {
    const db = useDb()
    const task = db.prepare('SELECT task_id, file_path, root_id, target_lang, status, output_path, source_type FROM tasks WHERE task_id = ?').get(taskId) as CoverageTaskRow | undefined
    if (!task?.file_path || !task?.root_id || !task?.target_lang) return
    const language = normalizeCoverageTargetLanguage(String(task.target_lang))
    if (!language) return
    const rootId = String(task.root_id)
    const rootPath = await resolveCoverageRootPath(rootId)
    const state = upsertCoverageTaskIndex(db, task, rootId, language, rootPath)
    if (!state) return
    applyTaskStateToSnapshots(db, rootId, language, String(task.file_path), task, state)
    clearCoverageCacheFor(rootId, language)
  } catch { /* index is optional */ }
}

export function getCoverageIndexSummary(targetLanguage?: string) {
  try {
    const db = useDb()
    const language = targetLanguage ? normalizeCoverageTargetLanguage(targetLanguage) : ''
    const params: any[] = []
    const where = language ? 'WHERE target_language = ?' : ''
    if (language) params.push(language)
    const rows = db.prepare(`
      SELECT status, COUNT(*) AS count FROM library_coverage_index ${where} GROUP BY status
    `).all(...params) as Array<{ status?: string, count?: number | string }>
    const summary = { available: false, total: 0, done: 0, missing: 0, review: 0, processing: 0, failed: 0, ignored: 0 }
    type IndexStatus = 'done' | 'missing' | 'review' | 'processing' | 'failed'
    const statuses = new Set<IndexStatus>(['done', 'missing', 'review', 'processing', 'failed'])
    for (const row of rows) {
      const status = String(row.status || '') as IndexStatus
      const count = Number(row.count || 0)
      if (!statuses.has(status)) continue
      summary[status] += count
      summary.total += count
      summary.available = true
    }
    if (language) {
      try {
        const missingRows = db.prepare(`
          SELECT root_id, path FROM library_coverage_index
          WHERE target_language = ? AND status = 'missing'
        `).all(language) as Array<{ root_id?: string, path?: string }>
        const missingKeys = new Set<string>()
        for (const row of missingRows) {
          if (!row?.root_id || !row.path) continue
          missingKeys.add(`${String(row.root_id)}\u0000${normalizePath(String(row.path))}`)
        }
        const ignoreRows = db.prepare(`
          SELECT root_id, path FROM library_coverage_ignores
          WHERE target_language = '*' OR target_language = ?
        `).all(language) as Array<{ root_id?: string, path?: string }>
        const ignoredKeys = new Set<string>()
        for (const row of ignoreRows) {
          if (!row?.root_id || !row.path) continue
          try {
            const key = `${String(row.root_id)}\u0000${normalizeCoverageIgnorePath(row.path)}`
            if (missingKeys.has(key)) ignoredKeys.add(key)
          } catch {
            /* skip malformed ignore rows individually */
          }
        }
        summary.ignored = ignoredKeys.size
        summary.missing = Math.max(0, summary.missing - summary.ignored)
      } catch { /* ignore table may not exist on very old databases */ }
    }
    return summary
  } catch {
    return { available: false, total: 0, done: 0, missing: 0, review: 0, processing: 0, failed: 0, ignored: 0 }
  }
}

function taskKey(filePath: string, targetLanguage: string) {
  return `${normalizePath(filePath)}\u0000${normalizeCoverageTargetLanguage(targetLanguage)}`
}

function timestampValue(value: unknown) {
  if (!value) return 0
  const parsed = new Date(String(value)).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

function compareTaskRecency(a: CoverageTaskRow, b: CoverageTaskRow) {
  const createdDiff = timestampValue(a.created_at) - timestampValue(b.created_at)
  if (createdDiff !== 0) return createdDiff
  const updatedDiff = timestampValue(a.updated_at) - timestampValue(b.updated_at)
  if (updatedDiff !== 0) return updatedDiff
  return String(a.task_id || '').localeCompare(String(b.task_id || ''))
}

function loadLatestTasks(rootId: string) {
  const latest = new Map<string, CoverageTaskRow>()
  let rows: CoverageTaskRow[] = []
  try {
    const db = useDb()
    rows = db.prepare(`
      SELECT task_id, file_path, root_id, target_lang, status, output_path, source_type, created_at, updated_at
      FROM tasks
      WHERE root_id = ?
      ORDER BY created_at ASC
    `).all(rootId) as CoverageTaskRow[]
  } catch {
    rows = []
  }

  for (const row of rows) {
    if (!row || !row.file_path) continue
    const key = taskKey(row.file_path, String(row.target_lang || ''))
    const current = latest.get(key)
    if (!current || compareTaskRecency(row, current) >= 0) {
      latest.set(key, row)
    }
  }
  return latest
}

function applyTaskOverlayToResult(result: CoverageResult, latest: Map<string, CoverageTaskRow>, rootPath: string): CoverageResult {
  if (!latest.size) return result
  const patch = (file: CoverageFile) => {
    const task = latest.get(taskKey(file.path, result.targetLanguage))
    if (!task) return file
    const state = taskCoverageState(task, rootPath)
    const subtitlePath = state.subtitlePath || file.subtitlePath
    const subtitleSource = state.subtitlePath ? 'sidecar' as const : file.subtitleSource
    const status = deriveCoverageStatus(task, Boolean(subtitlePath || subtitleSource))
    return {
      ...file,
      status,
      ...(task.task_id ? { taskId: String(task.task_id) } : {}),
      taskStatus: String(task.status || ''),
      ...(subtitlePath ? { subtitlePath } : {}),
      ...(subtitleSource ? { subtitleSource } : {}),
      ...(task.updated_at || task.created_at ? { updatedAt: toUtcIsoString(task.updated_at || task.created_at) } : {})
    }
  }

  const files = result.files.map(patch)
  const series = result.series.map(group => ({ ...group, files: group.files.map(patch) }))
  return { ...result, files, series, summary: summarizeFiles(files) }
}

async function overlayCoverageTasks(result: CoverageResult): Promise<CoverageResult> {
  const latest = loadLatestTasks(result.rootId)
  if (!latest.size) return overlayCoverageIgnores(result)
  const rootPath = await resolveCoverageRootPath(result.rootId)
  try {
    syncLatestTasksToIndex(useDb(), result.rootId, result.targetLanguage, latest, rootPath)
  } catch { /* index is optional */ }
  return overlayCoverageIgnores(applyTaskOverlayToResult(result, latest, rootPath))
}

async function listSidecarCandidates(directory: string, stem: string) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return []
  }

  const stemPrefix = `${stem.toLowerCase()}.`
  const candidates: Array<{ path: string, tag: string, extension: string }> = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const lowerName = entry.name.toLowerCase()
    if (!lowerName.startsWith(stemPrefix)) continue
    const remainder = entry.name.slice(stem.length + 1)
    const dot = remainder.lastIndexOf('.')
    const extension = (dot >= 0 ? remainder.slice(dot + 1) : remainder).toLowerCase()
    if (!SIDECAR_EXTENSIONS.includes(extension)) continue
    candidates.push({
      path: join(directory, entry.name),
      tag: dot >= 0 ? remainder.slice(0, dot).trim() : '',
      extension
    })
  }
  return candidates
}

async function findExistingSubtitle(
  videoAbsolutePath: string,
  targetLanguage: string
): Promise<SubtitleSidecarMatch | null> {
  const directory = dirname(videoAbsolutePath)
  const stem = basename(videoAbsolutePath).replace(/\.[^.]+$/, '')
  const normalizedTarget = normalizeCoverageLanguage(targetLanguage) || normalizeLanguageToken(targetLanguage)
  const aliases = sidecarAliases(targetLanguage)
  const directories = [directory, join(directory, 'SubX')]

  const tagged: Array<{ path: string, language: string, directoryIndex: number, extension: string }> = []
  const generic: Array<{ path: string, directoryIndex: number, extension: string }> = []

  for (let directoryIndex = 0; directoryIndex < directories.length; directoryIndex += 1) {
    const candidates = await listSidecarCandidates(directories[directoryIndex]!, stem)
    for (const candidate of candidates) {
      if (!candidate.tag) {
        generic.push({ path: candidate.path, directoryIndex, extension: candidate.extension })
        continue
      }
      if (/\bforced\b|强制/i.test(candidate.tag)) continue
      const tag = normalizeLanguageToken(candidate.tag)
      const normalizedTag = normalizeCoverageLanguage(candidate.tag)
      const matchesAlias = aliases.has(tag) || aliases.has(tag.replaceAll('_', '-'))
      if (matchesAlias || (normalizedTarget && normalizedTag === normalizedTarget)) {
        tagged.push({
          path: candidate.path,
          language: normalizedTag || normalizedTarget,
          directoryIndex,
          extension: candidate.extension
        })
      }
    }
  }

  const compare = (
    a: { directoryIndex: number, extension: string, path: string },
    b: { directoryIndex: number, extension: string, path: string }
  ) => (
    a.directoryIndex - b.directoryIndex
    || sidecarExtensionPriority(a.extension) - sidecarExtensionPriority(b.extension)
    || a.path.localeCompare(b.path)
  )

  if (tagged.length) {
    tagged.sort(compare)
    return { path: tagged[0]!.path, language: tagged[0]!.language }
  }
  if (generic.length) {
    generic.sort(compare)
    return { path: generic[0]!.path }
  }
  return null
}

async function findEmbeddedSubtitle(
  videoPath: string,
  rootId: string,
  videoAbsolutePath: string,
  normalizedTarget: string
): Promise<EmbeddedTrackMatch | null> {
  let size = 0
  let mtimeMs = 0
  try {
    const stats = await stat(videoAbsolutePath)
    size = stats.size
    mtimeMs = stats.mtimeMs
  } catch {
    size = 0
    mtimeMs = 0
  }

  const cacheKey = `${videoAbsolutePath}\u0000${size}\u0000${mtimeMs}\u0000${normalizedTarget}`
  const now = Date.now()
  const cached = embeddedSubtitleCache.get(cacheKey)
  if (cached && cached.expiresAt > now) return cached.match

  let match: EmbeddedTrackMatch | null = null
  try {
    const media = await VideoService.probeMedia(videoPath, rootId)
    const track = (media.subtitleTracks || []).find((item) => (
      !item.isForced
      && normalizeCoverageLanguage(item.language, item.title) === normalizedTarget
    ))
    if (track) {
      match = {
        language: normalizeCoverageLanguage(track.language, track.title) || normalizedTarget,
        title: String(track.title || track.language || '').trim()
      }
    }
  } catch {
    match = null
  }

  embeddedSubtitleCache.set(cacheKey, {
    size,
    mtimeMs,
    expiresAt: now + EMBEDDED_CACHE_TTL_MS,
    match
  })
  return match
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  const workerCount = Math.max(1, Math.min(concurrency, items.length))
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex
      nextIndex += 1
      if (index >= items.length) return
      results[index] = await mapper(items[index]!, index)
    }
  })
  await Promise.all(workers)
  return results
}

export function clearLibraryCoverageCache() {
  coverageCache.clear()
}

export function clearEmbeddedSubtitleCache() {
  embeddedSubtitleCache.clear()
}

export async function getCachedLibraryCoverage(
  rootId: string,
  options: { targetLanguage?: string, includeEmbedded?: boolean } = {}
): Promise<CoverageResult | null> {
  const { targetLanguage, includeEmbedded } = await resolveCoverageOptions(options)
  const snapshot = readCoverageSnapshot(rootId, targetLanguage, includeEmbedded)
  if (snapshot) {
    const result = overlayCoverageIndex({ ...snapshot, targetLanguage, hasCache: true })
    result.hasCache = true
    result.warnings = getCoveragePersistenceWarnings(rootId, targetLanguage)
    return overlayCoverageTasks(result)
  }

  // Snapshots are variant-specific. Never reconstruct from the shared index:
  // its rows don't carry includeEmbedded and can belong to another variant.
  return null
}

export async function scanLibraryCoverage(
  rootId: string,
  options: { targetLanguage?: string, refresh?: boolean, includeEmbedded?: boolean } = {}
): Promise<CoverageResult> {
  const { targetLanguage, includeEmbedded } = await resolveCoverageOptions(options)
  const normalizedTarget = normalizeCoverageLanguage(targetLanguage) || normalizeLanguageToken(targetLanguage)

  const cacheKey = coverageCacheKey(rootId, targetLanguage, includeEmbedded)
  const cached = coverageCache.get(cacheKey)
  if (!options.refresh && cached && Date.now() - cached.cachedAt < COVERAGE_CACHE_TTL_MS) {
    return overlayCoverageTasks(cached.result)
  }

  const [root, scanned] = await Promise.all([
    getMediaRoot(rootId),
    scanMediaFolder(rootId, '')
  ])
  const rootPath = resolve(root.path)
  const latestTasks = loadLatestTasks(rootId)

  const files = await mapWithConcurrency(scanned.files, EMBEDDED_PROBE_CONCURRENCY, async (video) => {
    const absoluteVideoPath = resolve(rootPath, video.path)
    const sidecar = await findExistingSubtitle(absoluteVideoPath, targetLanguage)
    const embedded = !sidecar && includeEmbedded
      ? await findEmbeddedSubtitle(video.path, video.rootId || root.id, absoluteVideoPath, normalizedTarget)
      : null
    const task = latestTasks.get(taskKey(video.path, targetLanguage))
    const seriesKey = deriveSeriesKey(video.path, video.rootId || root.id)
    const seriesTitle = deriveSeriesTitle(video.path)
    const status = deriveCoverageStatus(task, Boolean(sidecar || embedded))
    const updatedAt = task ? toUtcIsoString(task.updated_at || task.created_at) : ''
    const subtitlePath = sidecar
      ? relative(rootPath, sidecar.path).replaceAll('\\', '/')
      : ''

    const episodeKey = episodeGroupKey(video.path) || undefined
    return {
      path: video.path,
      name: video.name,
      rootId: video.rootId || root.id,
      seriesKey,
      seriesTitle,
      status,
      targetLanguage,
      ...(task?.task_id ? { taskId: String(task.task_id) } : {}),
      ...(task?.status ? { taskStatus: String(task.status) } : {}),
      ...(subtitlePath ? { subtitlePath, subtitleSource: 'sidecar' as const } : {}),
      ...(sidecar?.language ? { matchedLanguage: sidecar.language } : {}),
      ...(embedded
        ? {
            subtitleSource: 'embedded' as const,
            matchedLanguage: embedded.language,
            ...(embedded.title ? { embeddedTrackTitle: embedded.title } : {})
          }
        : {}),
      ...(video.mtimeMs ? { mtime: new Date(video.mtimeMs).toISOString() } : {}),
      ...(updatedAt ? { updatedAt } : {}),
      ...(episodeKey ? { episodeKey } : {})
    }
  })

  files.sort((a, b) => a.path.localeCompare(b.path, 'zh-CN'))

  const baseResult: CoverageResult = {
    rootId: scanned.rootId || root.id,
    rootName: scanned.rootName || root.name,
    targetLanguage,
    scanned: Number(scanned.total ?? scanned.files.length),
    truncated: Boolean(scanned.truncated),
    cachedAt: new Date().toISOString(),
    hasCache: true,
    warnings: [],
    summary: summarizeFiles(files),
    series: groupFiles(files),
    files
  }
  // Probe can take a long time. Re-apply the latest task states before
  // persisting so a task that finished during the scan is not overwritten
  // back to "processing" by an older scan snapshot.
  const freshTasks = loadLatestTasks(baseResult.rootId)
  const result = applyTaskOverlayToResult(baseResult, freshTasks, rootPath)

  let warnings: string[] = []
  if (!result.truncated) {
    warnings = recordCoveragePersistenceOutcome(result.rootId, result.targetLanguage, [
      { target: 'index', result: persistCoverageIndex(result) },
      { target: 'snapshot', result: persistCoverageSnapshot(result, includeEmbedded) }
    ])
  }
  const finalResult: CoverageResult = { ...result, warnings }
  coverageCache.set(cacheKey, { cachedAt: Date.now(), result: finalResult })
  return overlayCoverageIgnores(finalResult)
}

export async function buildLibraryCoverage(
  rootId: string,
  options: { targetLanguage?: string, refresh?: boolean, includeEmbedded?: boolean } = {}
): Promise<CoverageResult> {
  return scanLibraryCoverage(rootId, options)
}
