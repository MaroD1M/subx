import type { CoverageStatus } from '~~/shared/coverageStatus'
import { useDb } from './db'
import { loadCoverageIgnoreMap } from './coverageIgnores'
import { normalizeCoverageTargetLanguage } from './libraryCoverage'

export interface CoverageIndexEntry {
  status: CoverageStatus
  subtitlePath?: string
  subtitleSource?: 'sidecar' | 'embedded'
  matchedLanguage?: string
  audioLanguage?: string
  audioTrackTitle?: string
}

export interface CoverageIndexFolder {
  status: CoverageStatus
  counts: Partial<Record<CoverageStatus, number>>
}

export interface CoverageIndexView {
  rootId: string
  targetLanguage: string
  hasCache: boolean
  cachedAt: string | null
  entries: Record<string, CoverageIndexEntry>
  folders: Record<string, CoverageIndexFolder>
}

function normalizePath(value: unknown) {
  return String(value || '')
    .replaceAll('\\', '/')
    .replace(/\/+/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .trim()
}

function folderStatus(counts: Partial<Record<CoverageStatus, number>>): CoverageStatus {
  if (counts.missing) return 'missing'
  if (counts.failed) return 'failed'
  if (counts.review) return 'review'
  if (counts.processing) return 'processing'
  if (counts.audio) return 'audio'
  if (counts.done) return 'done'
  return 'ignored'
}

export function buildCoverageIndexView(rootId: string, targetLanguage: string): CoverageIndexView {
  const language = normalizeCoverageTargetLanguage(targetLanguage)
  const entries: Record<string, CoverageIndexEntry> = {}
  const folders: Record<string, CoverageIndexFolder> = {}
  let cachedAt: string | null = null

  try {
    const db = useDb()
    const rows = db.prepare(`
      SELECT path, status, subtitle_path, subtitle_source, matched_language,
        audio_language, audio_track_title, scanned_at
      FROM library_coverage_index
      WHERE root_id = ? AND target_language = ?
    `).all(rootId, language) as Array<{
      path?: string
      status?: string
      subtitle_path?: string | null
      subtitle_source?: string | null
      matched_language?: string | null
      audio_language?: string | null
      audio_track_title?: string | null
      scanned_at?: string | null
    }>

    const ignores = loadCoverageIgnoreMap(rootId, language)
    for (const row of rows) {
      const path = normalizePath(row.path)
      if (!path) continue
      let status = String(row.status || 'missing') as CoverageStatus
      if (status === 'missing' && ignores.has(path)) status = 'ignored'
      entries[path] = {
        status,
        ...(row.subtitle_path ? { subtitlePath: String(row.subtitle_path) } : {}),
        ...(row.subtitle_source === 'sidecar' || row.subtitle_source === 'embedded'
          ? { subtitleSource: row.subtitle_source }
          : {}),
        ...(row.matched_language ? { matchedLanguage: String(row.matched_language) } : {}),
        ...(row.audio_language ? { audioLanguage: String(row.audio_language) } : {}),
        ...(row.audio_track_title ? { audioTrackTitle: String(row.audio_track_title) } : {}),
      }
      if (row.scanned_at && (!cachedAt || String(row.scanned_at) > cachedAt)) {
        cachedAt = String(row.scanned_at)
      }

      const segments = path.split('/')
      for (let index = 1; index < segments.length; index += 1) {
        const dir = segments.slice(0, index).join('/')
        const folder = folders[dir] || { status: 'ignored', counts: {} }
        folder.counts[status] = (folder.counts[status] || 0) + 1
        folders[dir] = folder
      }
    }

    for (const folder of Object.values(folders)) {
      folder.status = folderStatus(folder.counts)
    }
  } catch {
    /* older schema or database unavailable */
  }

  return {
    rootId,
    targetLanguage: language,
    hasCache: Object.keys(entries).length > 0,
    cachedAt,
    entries,
    folders
  }
}
