import type { BatchFileOverride, SubtitleOutputStyle, TrackPolicy } from '../types'

export interface CoverageTranslateFile {
  path: string
  name?: string
  rootId?: string
  seriesKey?: string
  seriesTitle?: string
  episodeKey?: string
}

export interface CoverageTranslateDefaults {
  model: string
  targetLanguage: string
  outputMode: 'translated' | 'bilingual' | 'original'
  subtitleFormat: 'srt' | 'ass' | 'vtt' | 'ttml' | 'both'
  bilingualLayout: 'translated_first' | 'original_first'
  stylePreset: string
  subtitleStyle: SubtitleOutputStyle
  trackPolicy: TrackPolicy
}

export type CoverageTranslateOverride = Pick<BatchFileOverride, 'sourceType' | 'trackIndex'>

export interface CoverageTranslatePayload {
  files: Array<{ path: string, rootId?: string } & CoverageTranslateOverride>
  defaults: CoverageTranslateDefaults
}

export function coverageTranslateFileKey(file: Pick<CoverageTranslateFile, 'path' | 'rootId'>): string {
  return `${file.rootId || 'default'}:${file.path}`
}

export function coverageTranslateDirectory(path: string): string {
  const normalized = String(path || '').replaceAll('\\', '/')
  const separator = normalized.lastIndexOf('/')
  return separator >= 0 ? normalized.slice(0, separator) : ''
}

export function coverageTranslateGroupKey(file: CoverageTranslateFile): string {
  const rootId = file.rootId || 'default'
  if (file.seriesKey) return `${rootId}:series:${file.seriesKey}`
  return `${rootId}:dir:${coverageTranslateDirectory(file.path)}`
}

export function buildCoverageTranslatePayload(
  files: CoverageTranslateFile[],
  overrides: Record<string, CoverageTranslateOverride | undefined>,
  defaults: CoverageTranslateDefaults
): CoverageTranslatePayload {
  return {
    files: files.map((file) => {
      const override = overrides[coverageTranslateFileKey(file)]
      const entry: { path: string, rootId?: string } & CoverageTranslateOverride = {
        path: file.path
      }
      if (file.rootId) entry.rootId = file.rootId
      if (override?.sourceType) entry.sourceType = override.sourceType
      if (override?.trackIndex != null) entry.trackIndex = override.trackIndex
      return entry
    }),
    defaults
  }
}

export const COVERAGE_IGNORE_BATCH_SIZE = 200

export function chunkCoverageIgnoreFiles<T>(files: readonly T[], size = COVERAGE_IGNORE_BATCH_SIZE): T[][] {
  const batchSize = Math.max(1, Math.floor(Number(size) || COVERAGE_IGNORE_BATCH_SIZE))
  const batches: T[][] = []
  for (let index = 0; index < files.length; index += batchSize) {
    batches.push(files.slice(index, index + batchSize))
  }
  return batches
}
