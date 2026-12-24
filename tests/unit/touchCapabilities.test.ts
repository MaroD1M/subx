import { describe, expect, it } from 'vitest'
import {
  TOUCH_CAPABILITIES,
  TOUCH_DESKTOP_ONLY_FEATURES,
  TOUCH_FULL_FEATURES,
  resolveDesktopFeatureNotice
} from '../../shared/touchCapabilities'

describe('touch capabilities', () => {
  it('splits full and desktop-only capabilities without overlap', () => {
    expect(TOUCH_CAPABILITIES.length).toBeGreaterThan(10)
    expect(TOUCH_FULL_FEATURES.length).toBeGreaterThan(4)
    expect(TOUCH_DESKTOP_ONLY_FEATURES.length).toBeGreaterThan(4)
    const fullIds = new Set(TOUCH_FULL_FEATURES.map(item => item.id))
    for (const feature of TOUCH_DESKTOP_ONLY_FEATURES) {
      expect(fullIds.has(feature.id)).toBe(false)
      expect(feature.desktopPath).toBeTruthy()
    }
  })

  it('resolves desktop-only notices for complex pages', () => {
    expect(resolveDesktopFeatureNotice('/automation')?.id).toBe('automation')
    expect(resolveDesktopFeatureNotice('/media-libraries')?.id).toBe('media-libraries')
    expect(resolveDesktopFeatureNotice('/glossary/')?.id).toBe('glossary')
    expect(resolveDesktopFeatureNotice('/glossary')?.id).toBe('glossary')
    expect(resolveDesktopFeatureNotice('/coverage')?.id).toBe('coverage')
    expect(resolveDesktopFeatureNotice('/settings', 'ai')?.id).toBe('settings-advanced')
    expect(resolveDesktopFeatureNotice('/settings', 'appearance')).toBeNull()
    expect(resolveDesktopFeatureNotice('/settings')).not.toBeNull()
    expect(resolveDesktopFeatureNotice('/review/task-123')).toMatchObject({
      id: 'review-advanced:task-123',
      actionTo: '/touch/review/task-123'
    })
  })

  it('does not show notices for supported or unrelated routes', () => {
    expect(resolveDesktopFeatureNotice('/')).toBeNull()
    expect(resolveDesktopFeatureNotice('/history')).toBeNull()
    expect(resolveDesktopFeatureNotice('/task/preview-done')).toBeNull()
    expect(resolveDesktopFeatureNotice('/touch')).toBeNull()
  })
})
