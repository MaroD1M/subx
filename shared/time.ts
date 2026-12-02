export const DEFAULT_TIME_ZONE = 'Asia/Shanghai'

const SQLITE_UTC_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/
const NAIVE_ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/
const formatterCache = new Map<string, Intl.DateTimeFormat>()

function getFormatter(locale: string, options: Intl.DateTimeFormatOptions, timeZone: string): Intl.DateTimeFormat {
  const key = `${locale}|${timeZone}|${JSON.stringify(options)}`
  let formatter = formatterCache.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone })
    formatterCache.set(key, formatter)
  }
  return formatter
}

export function normalizeTimeZone(value?: unknown, fallback = DEFAULT_TIME_ZONE): string {
  const candidate = String(value || '').trim()
  if (!candidate) return fallback
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date())
    return candidate
  } catch {
    return fallback
  }
}

export function resolveServerTimeZone(): string {
  if (typeof process === 'undefined' || !process.env) return DEFAULT_TIME_ZONE
  return normalizeTimeZone(process.env.NUXT_PUBLIC_TIME_ZONE || process.env.TZ, DEFAULT_TIME_ZONE)
}

export interface ZonedDateParts {
  year: number
  month: number
  day: number
}

export interface RecentCalendarDay extends ZonedDateParts {
  key: string
  label: string
}

export function getDatePartsInTimeZone(value: unknown, timeZone = resolveServerTimeZone()): ZonedDateParts | null {
  const parsed = parseTimestamp(value)
  if (!parsed) return null
  const zone = normalizeTimeZone(timeZone)
  const parts = getFormatter('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }, zone).formatToParts(parsed)
  const values: Record<string, number> = {}
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  if (!values.year || !values.month || !values.day) return null
  return { year: values.year, month: values.month, day: values.day }
}

export function dayKeyInTimeZone(value: unknown, timeZone = resolveServerTimeZone()): string {
  const parts = getDatePartsInTimeZone(value, timeZone)
  if (!parts) return ''
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`
}

export function getRecentCalendarDays(value: unknown, count: number, timeZone = resolveServerTimeZone()): RecentCalendarDay[] {
  const safeCount = Math.max(1, Math.floor(Number(count) || 1))
  const parts = getDatePartsInTimeZone(value, timeZone) ?? getDatePartsInTimeZone(new Date(), timeZone)!
  const anchor = new Date(Date.UTC(parts.year, parts.month - 1, parts.day))
  return Array.from({ length: safeCount }, (_, index) => {
    const date = new Date(anchor)
    date.setUTCDate(anchor.getUTCDate() - (safeCount - 1 - index))
    const year = date.getUTCFullYear()
    const month = date.getUTCMonth() + 1
    const day = date.getUTCDate()
    return {
      year,
      month,
      day,
      key: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      label: `${month}/${day}`
    }
  })
}

function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const zone = normalizeTimeZone(timeZone)
  const parts = getFormatter('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }, zone).formatToParts(date)
  const values: Record<string, number> = {}
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  const asUtc = Date.UTC(
    values.year!,
    values.month! - 1,
    values.day!,
    values.hour!,
    values.minute!,
    values.second!
  )
  return asUtc - date.getTime()
}

export function zonedDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  timeZone = resolveServerTimeZone()
): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute, second)
  const zone = normalizeTimeZone(timeZone)
  const firstOffset = timeZoneOffsetMs(new Date(target), zone)
  let utc = target - firstOffset
  const secondOffset = timeZoneOffsetMs(new Date(utc), zone)
  if (secondOffset !== firstOffset) utc = target - secondOffset
  return new Date(utc)
}

export function startOfCalendarDayInTimeZone(parts: ZonedDateParts, timeZone = resolveServerTimeZone()): Date {
  return zonedDateTimeToUtc(parts.year, parts.month, parts.day, 0, 0, 0, timeZone)
}

export function parseTimestamp(value: unknown): Date | null {
  if (value == null || value === '') return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value

  const raw = String(value).trim()
  if (!raw) return null
  if (SQLITE_UTC_PATTERN.test(raw)) {
    const parsed = new Date(`${raw.replace(' ', 'T')}Z`)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  if (NAIVE_ISO_PATTERN.test(raw)) {
    const parsed = new Date(`${raw}Z`)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }

  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function toDbUtcTimestamp(value: unknown): string | null {
  const parsed = parseTimestamp(value)
  if (!parsed) return null
  return parsed.toISOString().slice(0, 19).replace('T', ' ')
}

export function toUtcIsoString(value: unknown): string {
  if (value == null || value === '') return ''
  const parsed = parseTimestamp(value)
  if (!parsed) return String(value)
  return parsed.toISOString()
}

export function formatDateTime(value: unknown, timeZone = resolveServerTimeZone(), options: Intl.DateTimeFormatOptions = {}): string {
  const parsed = parseTimestamp(value)
  if (!parsed) return value == null || value === '' ? '-' : String(value)
  return getFormatter('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...options
  }, normalizeTimeZone(timeZone)).format(parsed)
}

export function formatClock(value: unknown, timeZone = resolveServerTimeZone()): string {
  const parsed = parseTimestamp(value)
  if (!parsed) return value == null || value === '' ? '-' : String(value)
  return getFormatter('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }, normalizeTimeZone(timeZone)).format(parsed)
}

export function formatLogTimestamp(value: unknown, timeZone = resolveServerTimeZone()): string {
  const parsed = parseTimestamp(value) || new Date()
  return getFormatter('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }, normalizeTimeZone(timeZone)).format(parsed)
}
