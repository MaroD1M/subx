// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  activeAppleTouchHref,
  activeBrandColor,
  activeFaviconHref,
  applyUiPreferences,
  normalizeHexColor,
  resolveBrandColor,
  resolveUiPalette,
  setCustomColor,
  setThemePreset
} from '../useUiPreferences'

function decodedFavicon() {
  return decodeURIComponent(activeFaviconHref.value.replace(/^data:image\/svg\+xml,/, ''))
}

beforeEach(() => {
  document.head.innerHTML = ''
  const root = document.documentElement
  root.removeAttribute('style')
  root.classList.remove('dark')
})

afterEach(() => {
  document.documentElement.classList.remove('dark')
})

describe('useUiPreferences', () => {
  it('resolves custom palettes to concrete hex colors', () => {
    expect(setCustomColor('#707070')).toBe(true)
    const palette = resolveUiPalette()
    expect(palette[500]).toBe('#707070')
    expect(palette[600]).toBe('#5c5c5c')
    expect(palette[700]).toBe('#4a4a4a')
    expect(palette[800]).toBe('#383838')
    for (const value of Object.values(palette)) {
      expect(value).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('ignores invalid custom colors without changing the active palette', () => {
    expect(setCustomColor('#2563eb')).toBe(true)
    expect(setCustomColor('#25')).toBe(false)
    expect(normalizeHexColor('#25')).toBeNull()
    expect(normalizeHexColor('#abc')).toBe('#aabbcc')
    expect(resolveUiPalette()[500]).toBe('#2563eb')
  })

  it('updates brand tokens and reactive favicon source from the selected theme', () => {
    setCustomColor('#707070')
    applyUiPreferences()

    const root = document.documentElement
    const expectedBrand = resolveBrandColor(resolveUiPalette(), false)
    expect(expectedBrand).toBe('#4a4a4a')
    expect(activeBrandColor.value).toBe(expectedBrand)
    expect(root.style.getPropertyValue('--app-brand')).toBe(expectedBrand)
    expect(root.style.getPropertyValue('--ui-primary')).toBe('#383838')
    expect(root.style.getPropertyValue('--color-primary-500')).toBe('#707070')
    expect(root.style.getPropertyValue('--ui-color-primary-500')).toBe('#707070')
    expect(activeFaviconHref.value).toMatch(/^data:image\/svg\+xml,/)
    expect(decodedFavicon()).toContain(`fill="${expectedBrand}"`)
    expect(activeAppleTouchHref.value.startsWith('data:image/png') || activeAppleTouchHref.value === '/apple-touch-icon.png').toBe(true)
  })

  it('updates the reactive favicon data url when a preset changes', () => {
    setThemePreset('blue')
    applyUiPreferences()

    expect(activeBrandColor.value).toBe('#1d4ed8')
    expect(activeFaviconHref.value).toMatch(/^data:image\/svg\+xml,/)
    expect(decodeURIComponent(activeFaviconHref.value)).toContain('fill="#1d4ed8"')
  })

  it('updates the brand token and favicon source for dark mode', () => {
    setThemePreset('amber')
    applyUiPreferences()
    expect(activeBrandColor.value).toBe('#b45309')
    expect(document.documentElement.style.getPropertyValue('--app-brand')).toBe('#b45309')
    expect(decodedFavicon()).toContain('fill="#b45309"')

    document.documentElement.classList.add('dark')
    applyUiPreferences()
    expect(activeBrandColor.value).toBe('#fbbf24')
    expect(document.documentElement.style.getPropertyValue('--app-brand')).toBe('#fbbf24')
    expect(document.documentElement.style.getPropertyValue('--ui-primary')).toBe('#fbbf24')
    expect(decodedFavicon()).toContain('fill="#fbbf24"')
  })
})
