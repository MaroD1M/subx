import { basename, dirname, join } from 'path'
import { LANGUAGE_ALIASES } from './trackPolicy'
import { outputLanguageTag } from './sourceLanguage'

const KNOWN_LANGUAGE_TAGS = new Set<string>(
  Object.values(LANGUAGE_ALIASES).flat().map(tag => tag.toLowerCase())
)

const LANGUAGE_TAG_PATTERN = /^([a-z]{2,})(?:[-_]([a-z]{2}|[a-z]{4}|\d{3}))?$/

const SCRIPT_CODES = new Set([
  'hans', 'hant', 'latn', 'cyrl', 'arab', 'grek', 'hebr',
  'deva', 'thai', 'jpan', 'kore', 'hani'
])

export function getMediaBaseName(filePath: string): string {
  return basename(filePath).replace(/\.[^.]+$/, '')
}

export function isSafeOutputSuffix(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,34}$/.test(String(value || ''))
}

export function isKnownLanguageTag(value: string): boolean {
  const tag = String(value || '').trim().toLowerCase()
  if (!tag) return false
  if (KNOWN_LANGUAGE_TAGS.has(tag)) return true
  const match = tag.match(LANGUAGE_TAG_PATTERN)
  if (!match || !KNOWN_LANGUAGE_TAGS.has(match[1]!)) return false
  const suffix = match[2]
  if (!suffix) return true
  if (/^\d{3}$/.test(suffix)) return true
  if (suffix.length === 2) return true
  return SCRIPT_CODES.has(suffix)
}

export function stripKnownLanguageSuffix(name: string): string {
  const index = name.lastIndexOf('.')
  if (index <= 0) return name
  return isKnownLanguageTag(name.slice(index + 1)) ? name.slice(0, index) : name
}

export function deriveOutputBaseName(filePath: string, sourceType?: string): string {
  const base = getMediaBaseName(filePath)
  if (sourceType !== 'external') return base
  const withoutLanguage = stripKnownLanguageSuffix(base)
  if (withoutLanguage === base) return base
  return withoutLanguage.replace(/\.(?:bilingual|original)$/i, '')
}

export function buildOriginalSubtitleCandidates(filePath: string, sourceType?: string): string[] {
  const relativeDir = dirname(filePath)
  const outputBaseName = deriveOutputBaseName(filePath, sourceType)
  const legacyBaseName = stripKnownLanguageSuffix(getMediaBaseName(filePath))
  const bases = Array.from(new Set([`${outputBaseName}.original`, outputBaseName, legacyBaseName]))
  const extensions = ['.srt', '.ass', '.ssa']
  return bases.flatMap(base => extensions.map(ext => join(relativeDir, `${base}${ext}`)))
}

export interface SubtitleOutputNameOptions {
  sourceType?: string
  outputMode?: string
  targetLanguage?: string
  sourceLanguage?: string
  subtitleFormat?: string
}

export function buildSubtitleOutputName(filePath: string, options: SubtitleOutputNameOptions): string {
  const outputBaseName = deriveOutputBaseName(filePath, options.sourceType)
  const outputExt = options.subtitleFormat === 'both' ? 'ass' : (options.subtitleFormat || 'srt')
  const outputMode = options.outputMode === 'original' || options.outputMode === 'bilingual'
    ? options.outputMode
    : 'translated'
  if (outputMode === 'original') {
    return `${outputBaseName}.original.${outputLanguageTag(options.sourceLanguage)}.${outputExt}`
  }
  if (outputMode === 'bilingual') {
    return `${outputBaseName}.bilingual.${String(options.targetLanguage || '')}.${outputExt}`
  }
  return `${outputBaseName}.${String(options.targetLanguage || '')}.${outputExt}`
}
