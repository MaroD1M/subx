import { describe, expect, it } from 'vitest'
import {
  cleanModeQuery,
  detectMobileRequestHeaders,
  detectMobileUserAgent,
  mapDesktopPathToTouch,
  mapTouchPathToDesktop,
  normalizeClientMode,
  queryClientMode
} from '../../shared/clientMode'

describe('client mode helpers', () => {
  it('normalizes cookie and query overrides', () => {
    expect(normalizeClientMode('touch')).toBe('touch')
    expect(normalizeClientMode('desktop')).toBe('desktop')
    expect(normalizeClientMode('abc')).toBeNull()
    expect(queryClientMode({ touch: '1' })).toBe('touch')
    expect(queryClientMode({ classic: '1' })).toBe('desktop')
    expect(queryClientMode({ desktop: '1' })).toBe('desktop')
    expect(queryClientMode({})).toBeNull()
    expect(cleanModeQuery({ touch: '1', tab: 'appearance' })).toEqual({ tab: 'appearance' })
  })

  it('maps desktop routes to touch equivalents', () => {
    expect(mapDesktopPathToTouch('/')).toBe('/touch')
    expect(mapDesktopPathToTouch('/history')).toBe('/touch/history')
    expect(mapDesktopPathToTouch('/task/t1')).toBe('/touch/task/t1')
    expect(mapDesktopPathToTouch('/review/r1')).toBe('/touch/review/r1')
    expect(mapDesktopPathToTouch('/settings', 'appearance')).toBe('/touch/settings')
    expect(mapDesktopPathToTouch('/settings', 'ai')).toBeNull()
    expect(mapDesktopPathToTouch('/automation')).toBeNull()
    expect(mapDesktopPathToTouch('/glossary')).toBeNull()
  })

  it('maps touch routes back to desktop equivalents', () => {
    expect(mapTouchPathToDesktop('/touch')).toBe('/')
    expect(mapTouchPathToDesktop('/touch/history')).toBe('/history')
    expect(mapTouchPathToDesktop('/touch/task/t1')).toBe('/task/t1')
    expect(mapTouchPathToDesktop('/touch/review/r1')).toBe('/review/r1')
    expect(mapTouchPathToDesktop('/touch/settings')).toBe('/settings?tab=appearance')
    expect(mapTouchPathToDesktop('/touch/configure')).toBe('/')
  })

  it('detects mobile user agents and client hints', () => {
    expect(detectMobileUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148')).toBe(true)
    expect(detectMobileUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36')).toBe(true)
    expect(detectMobileUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false)
    expect(detectMobileRequestHeaders({ 'sec-ch-ua-mobile': '?1', 'user-agent': 'Desktop' })).toBe(true)
    expect(detectMobileRequestHeaders({ 'sec-ch-ua-mobile': '?0', 'user-agent': 'iPhone' })).toBe(false)
    expect(detectMobileRequestHeaders({ 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148' })).toBe(true)
  })
})
