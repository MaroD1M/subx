import { basename, dirname, join } from 'path'
import { readdir, stat } from 'fs/promises'
import { analyzeSubtitleFileLanguage } from './subtitleLanguage'
import { VideoService } from './video'

export type CoverageMatchSource = 'tag' | 'content' | 'generic'

const EMBEDDED_CACHE_TTL_MS = 10 * 60_000
const SIDECAR_EXTENSIONS = ['srt', 'ass', 'ssa', 'vtt']

interface MediaProbeCacheEntry {
  size: number
  mtimeMs: number
  expiresAt: number
  subtitle: EmbeddedTrackMatch | null
  audio: EmbeddedTrackMatch | null
}

interface EmbeddedTrackMatch {
  language: string
  title: string
}

interface SubtitleSidecarMatch {
  path: string
  language?: string
  matchSource: CoverageMatchSource
}

const MEDIA_PROBE_CACHE_MAX = 3000
const mediaProbeCache = new Map<string, MediaProbeCacheEntry>()

function setMediaProbeCache(key: string, entry: MediaProbeCacheEntry) {
  if (!mediaProbeCache.has(key) && mediaProbeCache.size >= MEDIA_PROBE_CACHE_MAX) {
    const oldest = mediaProbeCache.keys().next().value
    if (oldest) mediaProbeCache.delete(oldest)
  }
  mediaProbeCache.set(key, entry)
}

export const languageAliases: Record<string, string> = {
  zh: 'zh',
  zho: 'zh-CN',
  chi: 'zh-CN',
  cmn: 'zh-CN',
  'zh-cn': 'zh-CN',
  'zh_cn': 'zh-CN',
  'zh-hans': 'zh-CN',
  'zh-hans-cn': 'zh-CN',
  'zh-hans-sg': 'zh-CN',
  'zh-sg': 'zh-CN',
  chs: 'zh-CN',
  zhs: 'zh-CN',
  sc: 'zh-CN',
  simp: 'zh-CN',
  simplified: 'zh-CN',
  '简体': 'zh-CN',
  '簡體': 'zh-CN',
  '简中': 'zh-CN',
  '中文': 'zh',
  '中字': 'zh',
  '汉语': 'zh',
  '漢語': 'zh',
  '华语': 'zh',
  '華語': 'zh',
  chinese: 'zh',
  mandarin: 'zh',
  '国语': 'zh',
  '國語': 'zh',
  '普通话': 'zh',
  '普通話': 'zh',
  'zh-tw': 'zh-TW',
  'zh_hk': 'zh-TW',
  'zh-hk': 'zh-TW',
  'zh-hant': 'zh-TW',
  'zh-hant-tw': 'zh-TW',
  'zh-hant-hk': 'zh-TW',
  'zh-hant-mo': 'zh-TW',
  'zh-mo': 'zh-TW',
  cht: 'zh-TW',
  zht: 'zh-TW',
  tc: 'zh-TW',
  trad: 'zh-TW',
  traditional: 'zh-TW',
  '繁体': 'zh-TW',
  '繁體': 'zh-TW',
  '繁中': 'zh-TW',
  yue: 'zh-yue',
  'zh-yue': 'zh-yue',
  cantonese: 'zh-yue',
  '粤语': 'zh-yue',
  '粵語': 'zh-yue',
  '广东话': 'zh-yue',
  '廣東話': 'zh-yue',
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
  const normalized = (normalizeCoverageLanguage(value) || normalizeLanguageToken(value)).trim()
  return normalized === 'zh' ? 'zh-CN' : normalized
}

export function normalizeCoverageLanguage(
  language?: string | null,
  title?: string | null
): string {
  const languageToken = normalizeLanguageToken(language)
  const titleToken = normalizeLanguageToken(title)
  const combined = `${languageToken} ${titleToken}`.trim()
  if (!combined) return ''

  if (/(?:^|[^a-z])(?:zh-tw|zh-hk|zh-hant|zh-mo|cht|zht|tc|trad|traditional)(?:[^a-z]|$)|繁体|繁體|繁中/.test(combined)) {
    return 'zh-TW'
  }
  if (/(?:^|[^a-z])(?:zh-cn|zh-hans|zh-sg|chs|zhs|sc|simp|simplified)(?:[^a-z]|$)|简体|簡體|简中/.test(combined)) {
    return 'zh-CN'
  }
  if (/(?:^|[^a-z])(?:yue|zh-yue|cantonese)(?:[^a-z]|$)|粤语|粵語|广东话|廣東話/.test(combined)) {
    return 'zh-yue'
  }

  for (const candidate of [languageToken, titleToken]) {
    if (!candidate) continue
    const direct = languageAliases[candidate]
    if (direct) return direct
    const word = candidate.split(/[\s.[\](){}&+,;/]+/).find(part => languageAliases[part])
    if (word) return languageAliases[word]!
  }
  return ''
}

export function coverageLanguageFamily(language?: string | null, title?: string | null): string {
  const normalized = normalizeCoverageLanguage(language, title) || normalizeLanguageToken(language)
  if (!normalized) return ''
  if (normalized === 'yue' || normalized === 'cantonese') return 'zh'
  return normalized.split('-')[0] || ''
}

export function matchesCoverageTarget(
  detected: string | null | undefined,
  target: string | null | undefined,
  mode: 'subtitle' | 'audio' = 'subtitle'
): boolean {
  const detectedLanguage = normalizeCoverageLanguage(detected) || normalizeLanguageToken(detected)
  const targetLanguage = normalizeCoverageTargetLanguage(target)
  if (!detectedLanguage || !targetLanguage) return false
  if (detectedLanguage === targetLanguage) return true
  const detectedFamily = coverageLanguageFamily(detectedLanguage)
  const targetFamily = coverageLanguageFamily(targetLanguage)
  if (detectedFamily === 'zh' && targetFamily === 'zh') return true
  if (mode === 'audio' && detectedFamily && detectedFamily === targetFamily) return true
  return false
}

function sidecarExtensionPriority(extension: string) {
  const index = SIDECAR_EXTENSIONS.indexOf(extension.toLowerCase())
  return index === -1 ? SIDECAR_EXTENSIONS.length : index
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

interface SidecarCandidate {
  path: string
  language?: string
  matchSource: CoverageMatchSource
  exact: boolean
  directoryIndex: number
  extension: string
}

export async function findExistingSubtitle(
  videoAbsolutePath: string,
  targetLanguage: string
): Promise<SubtitleSidecarMatch | null> {
  const directory = dirname(videoAbsolutePath)
  const stem = basename(videoAbsolutePath).replace(/\.[^.]+$/, '')
  const normalizedTarget = normalizeCoverageTargetLanguage(targetLanguage)
  const targetFamily = coverageLanguageFamily(normalizedTarget)
  const directories = [directory, join(directory, 'SubX')]
  const candidates: SidecarCandidate[] = []

  for (let directoryIndex = 0; directoryIndex < directories.length; directoryIndex += 1) {
    const files = await listSidecarCandidates(directories[directoryIndex]!, stem)
    for (const candidate of files) {
      if (candidate.tag && (/\bforced\b|强制/i.test(candidate.tag) || /\.forced\b/i.test(candidate.tag))) continue
      const normalizedTag = candidate.tag ? normalizeCoverageLanguage(candidate.tag) : ''
      const base = {
        path: candidate.path,
        directoryIndex,
        extension: candidate.extension
      }

      if (candidate.tag && normalizedTag) {
        if (!matchesCoverageTarget(normalizedTag, normalizedTarget, 'subtitle')) continue
        let language = normalizedTag
        let matchSource: CoverageMatchSource = 'tag'
        if (targetFamily === 'zh') {
          const analysis = await analyzeSubtitleFileLanguage(candidate.path)
          if (analysis && analysis.cjkCount === 0 && analysis.latinCount >= 20 && !analysis.isChinese) continue
          if (analysis?.isChinese && normalizedTag === 'zh') {
            language = analysis.variant
            matchSource = 'content'
          }
        }
        candidates.push({
          ...base,
          language,
          matchSource,
          exact: normalizeCoverageTargetLanguage(language) === normalizedTarget
        })
        continue
      }

      if (targetFamily === 'zh') {
        const analysis = await analyzeSubtitleFileLanguage(candidate.path)
        if (!analysis?.isChinese) continue
        candidates.push({
          ...base,
          language: analysis.variant,
          matchSource: 'generic',
          exact: false
        })
      } else {
        candidates.push({
          ...base,
          matchSource: 'generic',
          exact: false
        })
      }
    }
  }

  candidates.sort((a, b) => (
    Number(b.exact) - Number(a.exact)
    || (a.matchSource === 'generic' ? 1 : 0) - (b.matchSource === 'generic' ? 1 : 0)
    || a.directoryIndex - b.directoryIndex
    || sidecarExtensionPriority(a.extension) - sidecarExtensionPriority(b.extension)
    || a.path.localeCompare(b.path)
  ))

  const match = candidates[0]
  if (!match) return null
  return {
    path: match.path,
    ...(match.language ? { language: match.language } : {}),
    matchSource: match.matchSource
  }
}

export async function probeCoverageMedia(
  videoPath: string,
  rootId: string,
  videoAbsolutePath: string,
  targetLanguage: string
): Promise<{ subtitle: EmbeddedTrackMatch | null, audio: EmbeddedTrackMatch | null }> {
  const normalizedTarget = normalizeCoverageTargetLanguage(targetLanguage)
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
  const cached = mediaProbeCache.get(cacheKey)
  if (cached && cached.expiresAt > now) {
    return { subtitle: cached.subtitle, audio: cached.audio }
  }

  let subtitle: EmbeddedTrackMatch | null = null
  let audio: EmbeddedTrackMatch | null = null
  try {
    const media = await VideoService.probeMedia(videoPath, rootId)
    const subtitleMatches = (media.subtitleTracks || [])
      .filter(item => !item.isForced)
      .map(item => ({
        track: item,
        language: normalizeCoverageLanguage(item.language, item.title)
      }))
      .filter(item => item.language && matchesCoverageTarget(item.language, normalizedTarget, 'subtitle'))
    const subtitleChoice = subtitleMatches.find(item => normalizeCoverageTargetLanguage(item.language) === normalizedTarget)
      || subtitleMatches[0]
    if (subtitleChoice) {
      subtitle = {
        language: subtitleChoice.language,
        title: String(subtitleChoice.track.title || subtitleChoice.track.language || '').trim()
      }
    }

    const audioMatches = (media.audioTracks || [])
      .map(item => ({
        track: item,
        language: normalizeCoverageLanguage(item.language, item.title)
      }))
      .filter(item => item.language && matchesCoverageTarget(item.language, normalizedTarget, 'audio'))
    const audioChoice = audioMatches.find(item => normalizeCoverageTargetLanguage(item.language) === normalizedTarget)
      || audioMatches[0]
    if (audioChoice) {
      audio = {
        language: audioChoice.language,
        title: String(audioChoice.track.title || audioChoice.track.language || '').trim()
      }
    }
  } catch {
    subtitle = null
    audio = null
  }

  setMediaProbeCache(cacheKey, {
    size,
    mtimeMs,
    expiresAt: now + EMBEDDED_CACHE_TTL_MS,
    subtitle,
    audio
  })
  return { subtitle, audio }
}



export function clearCoverageMediaCache() {
  mediaProbeCache.clear()
}
