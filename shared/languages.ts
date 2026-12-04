export interface LanguageOption {
  label: string
  value: string
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { label: '简体中文', value: 'zh-CN' },
  { label: '繁体中文', value: 'zh-TW' },
  { label: '英语', value: 'en' },
  { label: '日语', value: 'ja' },
  { label: '韩语', value: 'ko' },
  { label: '西班牙语', value: 'es' },
  { label: '法语', value: 'fr' },
  { label: '德语', value: 'de' },
  { label: '俄语', value: 'ru' },
  { label: '葡萄牙语', value: 'pt' },
  { label: '意大利语', value: 'it' },
  { label: '阿拉伯语', value: 'ar' }
]

export const LANGUAGE_VALUES = LANGUAGE_OPTIONS.map(option => option.value)

export const OCR_LANGUAGE_OPTIONS: LanguageOption[] = [
  { label: '英语', value: 'en' },
  { label: '中文（简体）', value: 'zh-CN' },
  { label: '中文（繁体）', value: 'zh-TW' },
  { label: '日语', value: 'ja' },
  { label: '韩语', value: 'ko' },
  { label: '俄语', value: 'ru' },
  { label: '法语', value: 'fr' },
  { label: '德语', value: 'de' },
  { label: '西班牙语', value: 'es' },
  { label: '意大利语', value: 'it' },
  { label: '葡萄牙语', value: 'pt' },
  { label: '泰语', value: 'th' },
  { label: '阿拉伯语', value: 'ar' },
  { label: '印地语', value: 'hi' },
  { label: '土耳其语', value: 'tr' },
  { label: '越南语', value: 'vi' },
  { label: '乌克兰语', value: 'uk' },
  { label: '荷兰语', value: 'nl' },
  { label: '波兰语', value: 'pl' },
  { label: '瑞典语', value: 'sv' },
  { label: '丹麦语', value: 'da' },
  { label: '芬兰语', value: 'fi' },
  { label: '挪威语', value: 'no' },
  { label: '捷克语', value: 'cs' },
  { label: '希腊语', value: 'el' },
  { label: '希伯来语', value: 'he' },
  { label: '印尼语', value: 'id' },
  { label: '马来语', value: 'ms' }
]

export const ASR_LANGUAGE_OPTIONS: LanguageOption[] = [
  { label: '自动检测', value: 'auto' },
  { label: '英语', value: 'en' },
  { label: '日语', value: 'ja' },
  { label: '韩语', value: 'ko' },
  { label: '中文', value: 'zh' },
  { label: '俄语', value: 'ru' },
  { label: '法语', value: 'fr' },
  { label: '泰语', value: 'th' },
  { label: '西班牙语', value: 'es' },
  { label: '德语', value: 'de' },
  { label: '意大利语', value: 'it' },
  { label: '葡萄牙语', value: 'pt' }
]
