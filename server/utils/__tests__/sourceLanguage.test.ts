import { describe, expect, it } from 'vitest'
import {
  canonicalSourceLanguage,
  languageTagFromFileName,
  outputLanguageTag,
  refineSourceLanguageWithText,
  resolveStoredSourceLanguageTag
} from '../sourceLanguage'

const SIMPLIFIED_SAMPLE = '这是中文字幕，我们正在检查语言标识和简体内容。'
const TRADITIONAL_SAMPLE = '這是繁體中文字幕，我們正在檢查語言標識與繁體內容。'

describe('source language tags', () => {
  it('normalizes common ISO codes and names', () => {
    expect(canonicalSourceLanguage('eng')).toBe('en')
    expect(canonicalSourceLanguage('English')).toBe('en')
    expect(canonicalSourceLanguage('jpn')).toBe('ja')
    expect(canonicalSourceLanguage('kor')).toBe('ko')
    expect(canonicalSourceLanguage('fra')).toBe('fr')
    expect(canonicalSourceLanguage('ger')).toBe('de')
    expect(canonicalSourceLanguage('spa')).toBe('es')
    expect(canonicalSourceLanguage('ukr')).toBe('uk')
  })

  it('keeps generic Chinese conservative and respects script hints', () => {
    expect(canonicalSourceLanguage('chi')).toBe('zh')
    expect(canonicalSourceLanguage('zho')).toBe('zh')
    expect(canonicalSourceLanguage('cmn')).toBe('zh')
    expect(canonicalSourceLanguage('zh')).toBe('zh')
    expect(canonicalSourceLanguage('中文')).toBe('zh')
    expect(canonicalSourceLanguage('zh-CN')).toBe('zh-CN')
    expect(canonicalSourceLanguage('zh-Hans')).toBe('zh-CN')
    expect(canonicalSourceLanguage('chs')).toBe('zh-CN')
    expect(canonicalSourceLanguage('zh-TW')).toBe('zh-TW')
    expect(canonicalSourceLanguage('zh-Hant')).toBe('zh-TW')
    expect(canonicalSourceLanguage('cht')).toBe('zh-TW')
    expect(canonicalSourceLanguage('eng', '简体中文')).toBe('en')
    expect(canonicalSourceLanguage('', '简体中文')).toBe('zh-CN')
    expect(canonicalSourceLanguage('chi', '繁体')).toBe('zh-TW')
    expect(canonicalSourceLanguage('yue')).toBe('yue')
  })

  it('maps unknown or invalid source values to und', () => {
    expect(outputLanguageTag('unknown')).toBe('und')
    expect(outputLanguageTag('auto')).toBe('und')
    expect(outputLanguageTag('')).toBe('und')
    expect(outputLanguageTag('English-MWR')).toBe('und')
    expect(canonicalSourceLanguage('English-MWR')).toBe('')
  })

  it('reads language tags from subtitle filenames without mistaking release tags', () => {
    expect(languageTagFromFileName('Shows/Demo.zh-CN.srt')).toBe('zh-CN')
    expect(languageTagFromFileName('Movie.en.ass')).toBe('en')
    expect(languageTagFromFileName('Movie.chi.vtt')).toBe('zh')
    expect(languageTagFromFileName('Movie.English-MWR.srt')).toBe('')
    expect(languageTagFromFileName('Movie.srt')).toBe('')
    expect(languageTagFromFileName('Movie.zh-CN.forced.srt')).toBe('zh-CN')
    expect(languageTagFromFileName('Movie.en.sdh.srt')).toBe('en')
    expect(languageTagFromFileName('Movie.jpn.forced.ass')).toBe('ja')
    expect(languageTagFromFileName('Movie.en.hi.srt')).toBe('en')
    expect(languageTagFromFileName('Movie.hi.srt')).toBe('hi')
    expect(languageTagFromFileName('Movie.English-MWR.forced.srt')).toBe('')
  })

  it('refines generic or missing Chinese tags from subtitle text', () => {
    expect(refineSourceLanguageWithText('zh', SIMPLIFIED_SAMPLE)).toBe('zh-CN')
    expect(refineSourceLanguageWithText('zh', TRADITIONAL_SAMPLE)).toBe('zh-TW')
    expect(refineSourceLanguageWithText('', SIMPLIFIED_SAMPLE)).toBe('zh-CN')
    expect(refineSourceLanguageWithText('und', TRADITIONAL_SAMPLE)).toBe('zh-TW')
    expect(refineSourceLanguageWithText('', 'Hello world')).toBe('und')
    expect(refineSourceLanguageWithText('en', SIMPLIFIED_SAMPLE)).toBe('en')
  })

  it('resolves stored source language with legacy external filename fallback', () => {
    expect(resolveStoredSourceLanguageTag({ source_lang: 'jpn' })).toBe('ja')
    expect(resolveStoredSourceLanguageTag({ source_lang: '', source_type: 'external', source_subtitle_path: 'Shows/Movie.zh-CN.srt' })).toBe('zh-CN')
    expect(resolveStoredSourceLanguageTag({ source_lang: '', source_type: 'embedded' })).toBe('und')
  })
})
