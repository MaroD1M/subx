export type ClientMode = 'touch' | 'desktop'

export const CLIENT_MODE_COOKIE = 'subx-client-mode'
export const CLIENT_MODE_MAX_AGE = 60 * 60 * 24 * 365

function firstHeader(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return String(value[0] || '')
  return String(value || '')
}

export function normalizeClientMode(value: unknown): ClientMode | null {
  const raw = Array.isArray(value) ? value[0] : value
  if (raw === true || raw === 1) return null
  const text = String(raw ?? '').trim().toLowerCase()
  if (text === 'touch' || text === 'mobile' || text === '1') return 'touch'
  if (text === 'desktop' || text === 'classic' || text === '0') return 'desktop'
  return null
}

export function queryClientMode(query: Record<string, unknown> = {}): ClientMode | null {
  const touch = Array.isArray(query.touch) ? query.touch[0] : query.touch
  const classic = Array.isArray(query.classic) ? query.classic[0] : query.classic
  const desktop = Array.isArray(query.desktop) ? query.desktop[0] : query.desktop
  if (touch === '1' || touch === 1 || touch === true) return 'touch'
  if (classic === '1' || classic === 1 || classic === true || desktop === '1' || desktop === 1 || desktop === true) return 'desktop'
  return null
}

export function hasModeQuery(query: Record<string, unknown> = {}): boolean {
  return ['touch', 'classic', 'desktop'].some(key => Object.prototype.hasOwnProperty.call(query, key))
}

export function cleanModeQuery(query: Record<string, unknown> = {}): Record<string, unknown> {
  const next = { ...query }
  delete next.touch
  delete next.classic
  delete next.desktop
  return next
}

export function isTouchPath(path: string): boolean {
  return path === '/touch' || path.startsWith('/touch/')
}

export function mapDesktopPathToTouch(path: string, tab = ''): string | null {
  const normalized = String(path || '/').replace(/\/+$/, '') || '/'
  if (normalized === '/') return '/touch'
  if (normalized === '/history') return '/touch/history'
  if (normalized === '/settings') return tab === 'appearance' ? '/touch/settings' : null
  const taskMatch = normalized.match(/^\/task\/([^/]+)$/)
  if (taskMatch) return `/touch/task/${taskMatch[1]}`
  const reviewMatch = normalized.match(/^\/review\/([^/]+)$/)
  if (reviewMatch) return `/touch/review/${reviewMatch[1]}`
  return null
}

export function mapTouchPathToDesktop(path: string): string | null {
  const normalized = String(path || '/').replace(/\/+$/, '') || '/'
  if (normalized === '/touch') return '/'
  if (normalized === '/touch/history') return '/history'
  if (normalized === '/touch/settings') return '/settings?tab=appearance'
  if (normalized === '/touch/configure') return '/'
  const taskMatch = normalized.match(/^\/touch\/task\/([^/]+)$/)
  if (taskMatch) return `/task/${taskMatch[1]}`
  const reviewMatch = normalized.match(/^\/touch\/review\/([^/]+)$/)
  if (reviewMatch) return `/review/${reviewMatch[1]}`
  return null
}

export function detectMobileUserAgent(userAgent: string): boolean {
  const ua = String(userAgent || '')
  return /Android|iPhone|iPad|iPod|Mobile|Windows Phone|BlackBerry|Opera Mini/i.test(ua)
}

export function detectMobileRequestHeaders(headers: Record<string, string | string[] | undefined>): boolean {
  const chMobile = firstHeader(headers['sec-ch-ua-mobile']).trim()
  if (chMobile === '?1') return true
  if (chMobile === '?0') return false
  return detectMobileUserAgent(firstHeader(headers['user-agent']))
}
