import { basename } from 'path'
import { analyzeChineseSubtitleText } from './subtitleLanguage'

export const UNKNOWN_LANGUAGE_TAG = 'und'

const LANGUAGE_ALIASES: Record<string, string> = {
  en: 'en', eng: 'en', english: 'en', '英语': 'en', '英文': 'en',
  ja: 'ja', jpn: 'ja', japanese: 'ja', '日语': 'ja', '日文': 'ja',
  ko: 'ko', kor: 'ko', korean: 'ko', '韩语': 'ko', '韩文': 'ko',
  fr: 'fr', fra: 'fr', fre: 'fr', french: 'fr', '法语': 'fr', '法文': 'fr',
  de: 'de', deu: 'de', ger: 'de', german: 'de', '德语': 'de', '德文': 'de',
  es: 'es', spa: 'es', spanish: 'es', '西班牙语': 'es', '西语': 'es',
  it: 'it', ita: 'it', italian: 'it', '意大利语': 'it', '意语': 'it',
  pt: 'pt', por: 'pt', portuguese: 'pt', '葡萄牙语': 'pt', '葡语': 'pt',
  ru: 'ru', rus: 'ru', russian: 'ru', '俄语': 'ru', '俄文': 'ru',
  ar: 'ar', ara: 'ar', arabic: 'ar', '阿拉伯语': 'ar', '阿语': 'ar',
  th: 'th', tha: 'th', thai: 'th', '泰语': 'th', '泰文': 'th',
  vi: 'vi', vie: 'vi', vietnamese: 'vi', '越南语': 'vi',
  tr: 'tr', tur: 'tr', turkish: 'tr', '土耳其语': 'tr',
  uk: 'uk', ukr: 'uk', ukrainian: 'uk', '乌克兰语': 'uk',
  nl: 'nl', nld: 'nl', dut: 'nl', dutch: 'nl', '荷兰语': 'nl',
  pl: 'pl', pol: 'pl', polish: 'pl', '波兰语': 'pl',
  sv: 'sv', swe: 'sv', swedish: 'sv', '瑞典语': 'sv',
  da: 'da', dan: 'da', danish: 'da', '丹麦语': 'da',
  fi: 'fi', fin: 'fi', finnish: 'fi', '芬兰语': 'fi',
  no: 'no', nor: 'no', norwegian: 'no', '挪威语': 'no',
  cs: 'cs', ces: 'cs', cze: 'cs', czech: 'cs', '捷克语': 'cs',
  el: 'el', ell: 'el', gre: 'el', greek: 'el', '希腊语': 'el',
  he: 'he', heb: 'he', hebrew: 'he', '希伯来语': 'he',
  id: 'id', ind: 'id', indonesian: 'id', '印尼语': 'id',
  ms: 'ms', msa: 'ms', may: 'ms', malay: 'ms', '马来语': 'ms',
  hi: 'hi', hin: 'hi', hindi: 'hi', '印地语': 'hi'
}

const TRADITIONAL_CHINESE_PATTERN = /(?:^|[^a-z])(?:zh-(?:tw|hk|mo|hant)(?:-[a-z0-9]+)?|cht|zht|tc|trad|traditional)(?:[^a-z]|$)|繁体|繁體|繁中/i
const SIMPLIFIED_CHINESE_PATTERN = /(?:^|[^a-z])(?:zh-(?:cn|sg|hans)(?:-[a-z0-9]+)?|chs|zhs|sc|simp|simplified)(?:[^a-z]|$)|简体|簡體|简中/i
const CANTONESE_PATTERN = /(?:^|[^a-z])(?:yue|zh-yue|cantonese)(?:[^a-z]|$)|粤语|粵語|广东话|廣東話/i
const CHINESE_PATTERN = /(?:^|[^a-z])(?:zh|chi|zho|cmn|chinese|mandarin)(?:[^a-z]|$)|中文|汉语|漢語|华语|華語|国语|國語|普通话|普通話/i
const GENERIC_LANGUAGE_TAG_PATTERN = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?$/
const IGNORED_LANGUAGE_VALUES = new Set(['', 'auto', 'unknown', 'none', 'null', 'undefined', '未识别', '未知'])

function normalizeLanguageToken(value: unknown) {
  return String(value ?? '').trim().toLowerCase().replaceAll('_', '-')
}

function lookupAlias(value: string) {
  return LANGUAGE_ALIASES[value] || ''
}

function lookupTitleAlias(value: string) {
  if (!value) return ''
  const direct = lookupAlias(value)
  if (direct) return direct
  for (const part of value.split(/[^a-z0-9]+/).filter(Boolean)) {
    const found = lookupAlias(part)
    if (found) return found
  }
  return ''
}

function detectChinese(value: string) {
  if (!value) return ''
  if (CANTONESE_PATTERN.test(value)) return 'yue'
  if (TRADITIONAL_CHINESE_PATTERN.test(value)) return 'zh-TW'
  if (SIMPLIFIED_CHINESE_PATTERN.test(value)) return 'zh-CN'
  if (CHINESE_PATTERN.test(value)) return 'zh'
  return ''
}

function detectNamedLanguage(value: string, allowSegments = false) {
  if (!value) return ''
  const chinese = detectChinese(value)
  if (chinese) return chinese
  const direct = lookupAlias(value)
  if (direct) return direct
  return allowSegments ? lookupTitleAlias(value) : ''
}

export function canonicalSourceLanguage(language?: unknown, title?: unknown): string {
  const languageToken = normalizeLanguageToken(language)
  const titleToken = normalizeLanguageToken(title)
  if (IGNORED_LANGUAGE_VALUES.has(languageToken)) {
    return detectNamedLanguage(titleToken, true)
  }
  if (languageToken === 'und' || languageToken === 'undetermined') {
    return detectNamedLanguage(titleToken, true) || UNKNOWN_LANGUAGE_TAG
  }

  const chineseLanguage = detectChinese(languageToken)
  if (chineseLanguage) {
    if (chineseLanguage !== 'zh') return chineseLanguage
    return detectChinese(`${languageToken} ${titleToken}`) || 'zh'
  }

  const namedLanguage = lookupAlias(languageToken)
  if (namedLanguage) return namedLanguage

  if (GENERIC_LANGUAGE_TAG_PATTERN.test(languageToken)) return languageToken

  return detectNamedLanguage(titleToken, true)
}

export function outputLanguageTag(language?: unknown, title?: unknown): string {
  return canonicalSourceLanguage(language, title) || UNKNOWN_LANGUAGE_TAG
}

const SUBTITLE_FLAG_TOKENS = new Set(['forced', 'foreign', 'default', 'sdh', 'cc', 'original', 'bilingual'])

export function languageTagFromFileName(filePath: string): string {
  const name = basename(String(filePath || ''))
  const withoutExt = name.replace(/\.[^.]+$/, '')
  const tokens = withoutExt.split('.')
  for (let index = tokens.length - 1; index >= 1; index -= 1) {
    const token = tokens[index] || ''
    if (token === 'hi' && index > 1) {
      const previous = canonicalSourceLanguage(tokens[index - 1])
      if (previous) return previous
    }
    if (SUBTITLE_FLAG_TOKENS.has(token)) continue
    const language = canonicalSourceLanguage(token)
    if (language) return language
    break
  }
  return ''
}

export function refineSourceLanguageWithText(language: string, text: string): string {
  const normalized = canonicalSourceLanguage(language)
  if (normalized && normalized !== UNKNOWN_LANGUAGE_TAG && normalized !== 'zh') return normalized
  const analysis = analyzeChineseSubtitleText(text)
  if (analysis.isChinese && (normalized === 'zh' || normalized === UNKNOWN_LANGUAGE_TAG || !normalized)) {
    return analysis.variant || 'zh'
  }
  return normalized || UNKNOWN_LANGUAGE_TAG
}

export function resolveStoredSourceLanguageTag(task: {
  source_lang?: unknown
  sourceLanguage?: unknown
  source_type?: unknown
  source_subtitle_path?: unknown
  file_path?: unknown
}): string {
  const stored = canonicalSourceLanguage(task.source_lang ?? task.sourceLanguage)
  if (stored && stored !== UNKNOWN_LANGUAGE_TAG) return stored
  if (task.source_type === 'external') {
    const byName = languageTagFromFileName(String(task.source_subtitle_path || task.file_path || ''))
    if (byName) return byName
  }
  return stored || UNKNOWN_LANGUAGE_TAG
}
