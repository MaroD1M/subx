import { Converter, type ConverterFunction } from 'opencc-js'
import type { SubtitleEntry } from '../../types'

let cnToTw: ConverterFunction | null = null
let twToCn: ConverterFunction | null = null

function getConverter(toTraditional: boolean): ConverterFunction {
  if (toTraditional) {
    cnToTw ||= Converter({ from: 'cn', to: 'tw' })
    return cnToTw
  }
  twToCn ||= Converter({ from: 'tw', to: 'cn' })
  return twToCn
}

export function chineseVariantTarget(targetLanguage: string): 'zh-CN' | 'zh-TW' | null {
  const normalized = String(targetLanguage || '').trim().toLowerCase().replaceAll('_', '-')
  if (normalized === 'zh-cn' || normalized === 'zh-hans') return 'zh-TW'
  if (normalized === 'zh-tw' || normalized === 'zh-hant' || normalized === 'zh-hk') return 'zh-CN'
  return null
}

export function convertChineseText(text: string, targetLanguage: string): string {
  const target = chineseVariantTarget(targetLanguage)
  if (!target) return String(text || '')
  const converter = getConverter(target === 'zh-TW')
  return String(text || '')
    .split('\n')
    .map(line => converter(line))
    .join('\n')
}

export function buildChineseVariantEntries(entries: SubtitleEntry[], targetLanguage: string): SubtitleEntry[] {
  const target = chineseVariantTarget(targetLanguage)
  if (!target) return entries
  return entries.map(entry => ({
    ...entry,
    translatedText: entry.translatedText === undefined
      ? entry.translatedText
      : convertChineseText(String(entry.translatedText), targetLanguage)
  }))
}

export function buildChineseVariantPaths(
  outputPath: string,
  targetLanguage: string
): string[] {
  const target = chineseVariantTarget(targetLanguage)
  if (!target || !outputPath) return []
  const escaped = String(targetLanguage || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`\\.${escaped}(?=\\.[^.]+$)`)
  const variantPath = pattern.test(outputPath)
    ? outputPath.replace(pattern, `.${target}`)
    : outputPath.replace(/(\.[^.]+)$/, `.${target}$1`)
  return variantPath && variantPath !== outputPath ? [variantPath] : []
}
