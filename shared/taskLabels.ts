export const OUTPUT_MODE_LABELS: Record<string, string> = {
  translated: '仅译文',
  bilingual: '双语',
  original: '仅原文字幕'
}

export const OUTPUT_MODE_OPTIONS = [
  { label: '仅显示译文', value: 'translated' },
  { label: '双语对照', value: 'bilingual' },
  { label: '仅导出原字幕', value: 'original' }
]

export const SUBTITLE_FORMAT_LABELS: Record<string, string> = {
  srt: 'SRT',
  ass: 'ASS',
  vtt: 'VTT',
  ttml: 'TTML',
  both: 'SRT + ASS'
}

export const SUBTITLE_FORMAT_OPTIONS = [
  { label: 'SRT', value: 'srt' },
  { label: 'ASS', value: 'ass' },
  { label: 'VTT', value: 'vtt' },
  { label: 'TTML', value: 'ttml' },
  { label: 'SRT + ASS', value: 'both' }
]

export const BILINGUAL_LAYOUT_LABELS: Record<string, string> = {
  translated_first: '译文在上',
  original_first: '原文在上'
}

export const BILINGUAL_LAYOUT_OPTIONS = [
  { label: '译文在上', value: 'translated_first' },
  { label: '原文在上', value: 'original_first' }
]

export const SOURCE_TYPE_LABELS: Record<string, string> = {
  auto: '自动',
  embedded: '内嵌',
  external: '外挂',
  asr: 'ASR',
  ocr: 'OCR'
}

export const SOURCE_TYPE_LABELS_LONG: Record<string, string> = {
  auto: '自动判断',
  embedded: '内嵌字幕',
  external: '外挂字幕',
  asr: '语音识别',
  ocr: '图像字幕 OCR'
}

export function taskLabel(map: Record<string, string>, value: unknown, fallback = ''): string {
  return map[String(value || '')] || String(value || '') || fallback
}
