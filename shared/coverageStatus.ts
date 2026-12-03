export type CoverageStatus = 'done' | 'audio' | 'review' | 'processing' | 'failed' | 'missing' | 'ignored'

export interface CoverageSummary {
  total: number
  done: number
  audio: number
  review: number
  processing: number
  failed: number
  missing: number
  ignored: number
}

export const COVERAGE_STATUS_VALUES: CoverageStatus[] = [
  'missing',
  'failed',
  'review',
  'processing',
  'audio',
  'done',
  'ignored'
]

export function isChineseLanguage(value: string | null | undefined): boolean {
  const normalized = String(value || '').trim().toLowerCase().replaceAll('_', '-')
  return normalized === 'zh' || normalized === 'zh-yue' || normalized.startsWith('zh-')
    || normalized === 'zho' || normalized === 'chi' || normalized === 'cmn'
    || normalized === 'yue' || normalized === 'cantonese' || normalized === 'mandarin'
}

export function coverageStatusLabel(status: CoverageStatus, targetLanguage?: string | null): string {
  const chinese = isChineseLanguage(targetLanguage || 'zh-CN')
  switch (status) {
    case 'done': return chinese ? '中文字幕' : '目标字幕'
    case 'audio': return chinese ? '中文音轨' : '目标音轨'
    case 'review': return '待核对'
    case 'processing': return '处理中'
    case 'failed': return '失败'
    case 'missing': return '缺失'
    case 'ignored': return '已忽略'
    default: return '缺失'
  }
}

export function coverageStatusIcon(status: CoverageStatus): string {
  switch (status) {
    case 'done': return 'i-lucide-subtitles'
    case 'audio': return 'i-lucide-audio-lines'
    case 'review': return 'i-lucide-list-checks'
    case 'processing': return 'i-lucide-loader-2'
    case 'failed': return 'i-lucide-circle-x'
    case 'missing': return 'i-lucide-circle-dashed'
    case 'ignored': return 'i-lucide-eye-off'
    default: return 'i-lucide-circle-dashed'
  }
}

export function coverageStatusIconClass(status: CoverageStatus): string {
  switch (status) {
    case 'done': return 'text-success-600 dark:text-success-400'
    case 'audio': return 'text-info-600 dark:text-info-400'
    case 'review': return 'text-warning-600 dark:text-warning-400'
    case 'processing': return 'text-primary-600 dark:text-primary-400'
    case 'failed': return 'text-error-600 dark:text-error-400'
    case 'missing': return 'text-warning-600 dark:text-warning-400'
    case 'ignored': return 'text-gray-500 dark:text-gray-400'
    default: return 'text-warning-600 dark:text-warning-400'
  }
}

export function coverageStatusPillClass(status: CoverageStatus): string {
  switch (status) {
    case 'done': return 'app-pill-success'
    case 'audio': return 'app-pill-info'
    case 'review': return 'app-pill-warning'
    case 'processing': return 'app-pill-info'
    case 'failed': return 'app-pill-error'
    case 'missing': return 'app-pill-missing'
    case 'ignored': return 'app-pill-neutral'
    default: return 'app-pill-missing'
  }
}

export function coverageStatusRank(status: CoverageStatus): number {
  switch (status) {
    case 'missing': return 0
    case 'failed': return 1
    case 'review': return 2
    case 'processing': return 3
    case 'audio': return 4
    case 'ignored': return 5
    case 'done': return 6
    default: return 0
  }
}

export function isCoverageProcessable(status: CoverageStatus): boolean {
  return status === 'missing' || status === 'failed'
}

export function coverageWatchableRate(summary: Pick<CoverageSummary, 'total' | 'done' | 'audio' | 'ignored'>): number {
  const total = Math.max(0, Number(summary.total || 0) - Number(summary.ignored || 0))
  return total > 0 ? Math.round((Number(summary.done || 0) + Number(summary.audio || 0)) / total * 100) : 0
}

export function coverageSubtitleRate(summary: Pick<CoverageSummary, 'total' | 'done' | 'audio' | 'ignored'>): number {
  const total = Math.max(0, Number(summary.total || 0) - Number(summary.ignored || 0) - Number(summary.audio || 0))
  return total > 0 ? Math.round(Number(summary.done || 0) / total * 100) : 0
}

export function emptyCoverageSummary(): CoverageSummary {
  return { total: 0, done: 0, audio: 0, review: 0, processing: 0, failed: 0, missing: 0, ignored: 0 }
}
