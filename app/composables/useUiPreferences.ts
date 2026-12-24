import { computed, reactive, ref, watch } from 'vue'
import { BRAND_MARK_BARS, buildBrandMarkDataUrl } from '../utils/brandMark'

export type UiFontSize = 'compact' | 'standard' | 'comfortable' | 'custom'
export type UiDensity = 'comfortable' | 'compact'
export type UiThemePreset = 'teal' | 'blue' | 'indigo' | 'violet' | 'rose' | 'emerald' | 'amber' | 'custom'

export interface UiPreferences {
  fontSize: UiFontSize
  customFontPx: number
  themePreset: UiThemePreset
  customColor: string
  density: UiDensity
}

export const CUSTOM_FONT_MIN = 14
export const CUSTOM_FONT_MAX = 18

export type UiPaletteShade = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950
export type UiPalette = Record<UiPaletteShade, string>

export interface UiFontSizeOption {
  label: string
  value: UiFontSize
  rootPx: number
}

export interface UiThemePresetOption {
  label: string
  value: Exclude<UiThemePreset, 'custom'>
  color: string
  palette: UiPalette
}

const STORAGE_KEY = 'subx:ui-preferences'
const STATIC_APPLE_TOUCH_ICON = '/apple-touch-icon.png'
const HEX_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const FALLBACK_BRAND_COLOR = '#0f766e'

export const FONT_SIZE_OPTIONS: UiFontSizeOption[] = [
  { label: '紧凑', value: 'compact', rootPx: 15 },
  { label: '标准', value: 'standard', rootPx: 16 },
  { label: '舒适', value: 'comfortable', rootPx: 17 }
]

export const DENSITY_OPTIONS: Array<{ label: string, value: UiDensity, description: string }> = [
  { label: '标准密度', value: 'comfortable', description: '更舒缓的间距与卡片留白' },
  { label: '紧凑密度', value: 'compact', description: '同屏展示更多列表与设置项' }
]

export const THEME_PRESETS: UiThemePresetOption[] = [
  {
    label: '青绿',
    value: 'teal',
    color: '#14b8a6',
    palette: {
      50: '#f0fdfa', 100: '#ccfbf1', 200: '#99f6e4', 300: '#5eead4', 400: '#2dd4bf',
      500: '#14b8a6', 600: '#0d9488', 700: '#0f766e', 800: '#115e59', 900: '#134e4a', 950: '#042f2e'
    }
  },
  {
    label: '蓝色',
    value: 'blue',
    color: '#3b82f6',
    palette: {
      50: '#eff6ff', 100: '#dbeafe', 200: '#bfdbfe', 300: '#93c5fd', 400: '#60a5fa',
      500: '#3b82f6', 600: '#2563eb', 700: '#1d4ed8', 800: '#1e40af', 900: '#1e3a8a', 950: '#172554'
    }
  },
  {
    label: '靛蓝',
    value: 'indigo',
    color: '#6366f1',
    palette: {
      50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe', 300: '#a5b4fc', 400: '#818cf8',
      500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', 800: '#3730a3', 900: '#312e81', 950: '#1e1b4b'
    }
  },
  {
    label: '紫罗兰',
    value: 'violet',
    color: '#8b5cf6',
    palette: {
      50: '#f5f3ff', 100: '#ede9fe', 200: '#ddd6fe', 300: '#c4b5fd', 400: '#a78bfa',
      500: '#8b5cf6', 600: '#7c3aed', 700: '#6d28d9', 800: '#5b21b6', 900: '#4c1d95', 950: '#2e1065'
    }
  },
  {
    label: '玫红',
    value: 'rose',
    color: '#f43f5e',
    palette: {
      50: '#fff1f2', 100: '#ffe4e6', 200: '#fecdd3', 300: '#fda4af', 400: '#fb7185',
      500: '#f43f5e', 600: '#e11d48', 700: '#be123c', 800: '#9f1239', 900: '#881337', 950: '#4c0519'
    }
  },
  {
    label: '翡翠',
    value: 'emerald',
    color: '#10b981',
    palette: {
      50: '#ecfdf5', 100: '#d1fae5', 200: '#a7f3d0', 300: '#6ee7b7', 400: '#34d399',
      500: '#10b981', 600: '#059669', 700: '#047857', 800: '#065f46', 900: '#064e3b', 950: '#022c22'
    }
  },
  {
    label: '琥珀',
    value: 'amber',
    color: '#f59e0b',
    palette: {
      50: '#fffbeb', 100: '#fef3c7', 200: '#fde68a', 300: '#fcd34d', 400: '#fbbf24',
      500: '#f59e0b', 600: '#d97706', 700: '#b45309', 800: '#92400e', 900: '#78350f', 950: '#451a03'
    }
  }
]

const DEFAULT_PREFERENCES: UiPreferences = {
  fontSize: 'standard',
  customFontPx: 16,
  themePreset: 'teal',
  customColor: '',
  density: 'comfortable'
}

const preferences = reactive<UiPreferences>({ ...DEFAULT_PREFERENCES })
const activeDarkMode = ref(false)
export const activeAppleTouchHref = ref(STATIC_APPLE_TOUCH_ICON)
let initialized = false
let darkObserver: MutationObserver | null = null
let cachedAppleTouchColor = ''

function hasDom() {
  return typeof window !== 'undefined' && typeof document !== 'undefined'
}

function hasLocalStorage() {
  return hasDom() && typeof localStorage !== 'undefined'
}

function isFontSize(value: unknown): value is UiFontSize {
  return value === 'custom' || FONT_SIZE_OPTIONS.some(option => option.value === value)
}

function isDensity(value: unknown): value is UiDensity {
  return value === 'comfortable' || value === 'compact'
}

function clampFontPx(value: unknown) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 16
  return Math.min(CUSTOM_FONT_MAX, Math.max(CUSTOM_FONT_MIN, Math.round(parsed)))
}

function isThemePreset(value: unknown): value is UiThemePreset {
  return value === 'custom' || THEME_PRESETS.some(preset => preset.value === value)
}

export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string' || !HEX_PATTERN.test(value.trim())) return null
  const hex = value.trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(hex)) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
  }
  return hex
}

export function normalizeHex(value: string) {
  return normalizeHexColor(value) ?? value.trim().toLowerCase()
}

function isHex(value: unknown): value is string {
  return normalizeHexColor(value) !== null
}

function parseHexColor(value: string) {
  const hex = normalizeHexColor(value)
  if (!hex) return null
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16)
  ] as const
}

function mixHex(base: string, target: string, basePercent: number): string {
  const baseRgb = parseHexColor(base) ?? parseHexColor(FALLBACK_BRAND_COLOR)!
  const targetRgb = parseHexColor(target)!
  const ratio = Math.min(100, Math.max(0, basePercent)) / 100
  const channel = (index: 0 | 1 | 2) => (
    Math.round(baseRgb[index] * ratio + targetRgb[index] * (1 - ratio))
      .toString(16)
      .padStart(2, '0')
  )
  return `#${channel(0)}${channel(1)}${channel(2)}`
}

function buildCustomPalette(color: string): UiPalette {
  const base = normalizeHexColor(color) ?? FALLBACK_BRAND_COLOR
  return {
    50: mixHex(base, '#ffffff', 8),
    100: mixHex(base, '#ffffff', 16),
    200: mixHex(base, '#ffffff', 28),
    300: mixHex(base, '#ffffff', 42),
    400: mixHex(base, '#ffffff', 62),
    500: base,
    600: mixHex(base, '#000000', 82),
    700: mixHex(base, '#000000', 66),
    800: mixHex(base, '#000000', 50),
    900: mixHex(base, '#000000', 38),
    950: mixHex(base, '#000000', 28)
  }
}

export function resolveUiPalette(source: UiPreferences = preferences): UiPalette {
  if (source.themePreset === 'custom' && isHex(source.customColor)) {
    return buildCustomPalette(source.customColor)
  }
  const preset = THEME_PRESETS.find(item => item.value === source.themePreset) ?? THEME_PRESETS[0]!
  return preset.palette
}

export function resolveBrandColor(palette: UiPalette, dark = false) {
  return dark ? palette[400] : palette[700]
}

export const effectiveFontPx = computed(() => {
  if (preferences.fontSize === 'custom') return clampFontPx(preferences.customFontPx)
  return FONT_SIZE_OPTIONS.find(option => option.value === preferences.fontSize)?.rootPx ?? 16
})

export const effectiveThemeColor = computed(() => {
  const custom = normalizeHexColor(preferences.customColor)
  if (preferences.themePreset === 'custom' && custom) {
    return custom
  }
  return THEME_PRESETS.find(item => item.value === preferences.themePreset)?.color ?? THEME_PRESETS[0]!.color
})

export const activeBrandColor = computed(() => resolveBrandColor(resolveUiPalette(), activeDarkMode.value))
export const activeFaviconHref = computed(() => buildBrandMarkDataUrl(activeBrandColor.value))

function buildAppleTouchIcon(color: string): string {
  if (!hasDom()) return ''
  try {
    const canvas = document.createElement('canvas')
    const size = 180
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return ''
    ctx.scale(size / 64, size / 64)
    ctx.fillStyle = color
    ctx.beginPath()
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(0, 0, 64, 64, 16)
    } else {
      ctx.rect(0, 0, 64, 64)
    }
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    for (const bar of BRAND_MARK_BARS) {
      ctx.globalAlpha = bar.opacity
      ctx.beginPath()
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bar.x, bar.y, bar.width, bar.height, bar.rx)
      } else {
        ctx.rect(bar.x, bar.y, bar.width, bar.height)
      }
      ctx.fill()
    }
    ctx.globalAlpha = 1
    return canvas.toDataURL('image/png')
  } catch {
    return ''
  }
}

function refreshAppleTouchIcon(color: string) {
  const normalized = normalizeHexColor(color) ?? FALLBACK_BRAND_COLOR
  if (cachedAppleTouchColor === normalized) return
  cachedAppleTouchColor = normalized
  const dataUrl = buildAppleTouchIcon(normalized)
  activeAppleTouchHref.value = dataUrl || STATIC_APPLE_TOUCH_ICON
}

function loadStoredPreferences() {
  if (!hasLocalStorage()) return
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (isFontSize(parsed?.fontSize)) preferences.fontSize = parsed.fontSize
    if (parsed?.customFontPx != null) preferences.customFontPx = clampFontPx(parsed.customFontPx)
    if (isThemePreset(parsed?.themePreset)) preferences.themePreset = parsed.themePreset
    if (isDensity(parsed?.density)) preferences.density = parsed.density
    const customColor = normalizeHexColor(parsed?.customColor)
    if (customColor) preferences.customColor = customColor
  } catch {
    // Ignore malformed or unavailable storage.
  }
}

function persistPreferences() {
  if (!hasLocalStorage()) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      fontSize: preferences.fontSize,
      customFontPx: preferences.customFontPx,
      themePreset: preferences.themePreset,
      customColor: preferences.customColor,
      density: preferences.density
    }))
  } catch {
    // Ignore storage failures (private mode, quota, etc.).
  }
}

export function applyUiPreferences() {
  if (!hasDom()) return
  const root = document.documentElement
  root.style.fontSize = `${effectiveFontPx.value}px`
  const useCompactDensity = preferences.density === 'compact'
  if (root.classList.contains('density-compact') !== useCompactDensity) {
    root.classList.toggle('density-compact', useCompactDensity)
  }

  const palette = resolveUiPalette()
  const isDark = root.classList.contains('dark')
  activeDarkMode.value = isDark
  const primary = isDark ? palette[400] : palette[800]
  const brand = resolveBrandColor(palette, isDark)

  root.style.setProperty('--ui-primary', primary, 'important')
  root.style.setProperty('--app-primary', primary, 'important')
  root.style.setProperty('--app-brand', brand, 'important')
  root.style.setProperty('--color-primary', primary, 'important')

  for (const [shade, value] of Object.entries(palette)) {
    root.style.setProperty(`--ui-color-primary-${shade}`, value, 'important')
    root.style.setProperty(`--color-primary-${shade}`, value, 'important')
  }

  refreshAppleTouchIcon(brand)
}

function ensureDarkModeObserver() {
  if (!hasDom() || darkObserver) return
  darkObserver = new MutationObserver((mutations) => {
    if (mutations.some(mutation => mutation.attributeName === 'class')) {
      applyUiPreferences()
    }
  })
  darkObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

export function setFontSize(value: UiFontSize) {
  if (isFontSize(value)) preferences.fontSize = value
}

export function setCustomFontSize(value: unknown) {
  preferences.customFontPx = clampFontPx(value)
  preferences.fontSize = 'custom'
}

export function setThemePreset(value: UiThemePreset) {
  if (!isThemePreset(value)) return
  if (value === 'custom' && !normalizeHexColor(preferences.customColor)) {
    preferences.customColor = effectiveThemeColor.value
  }
  preferences.themePreset = value
}

export function setCustomColor(value: string) {
  const normalized = normalizeHexColor(value)
  if (!normalized) return false
  preferences.customColor = normalized
  preferences.themePreset = 'custom'
  return true
}

export function setDensity(value: UiDensity) {
  if (isDensity(value)) preferences.density = value
}

export function initializeUiPreferences() {
  if (!hasDom() || initialized) {
    applyUiPreferences()
    return
  }
  initialized = true
  loadStoredPreferences()
  watch(preferences, () => {
    applyUiPreferences()
    persistPreferences()
  }, { deep: true })
  ensureDarkModeObserver()
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (event.key !== STORAGE_KEY) return
      loadStoredPreferences()
      applyUiPreferences()
    })
  }
  applyUiPreferences()
}

export function useUiPreferences() {
  initializeUiPreferences()

  return {
    preferences,
    fontSizes: FONT_SIZE_OPTIONS,
    densities: DENSITY_OPTIONS,
    themePresets: THEME_PRESETS,
    effectiveColor: effectiveThemeColor,
    effectiveFontPx,
    activeBrandColor,
    activeFaviconHref,
    activeAppleTouchHref,
    customFontMin: CUSTOM_FONT_MIN,
    customFontMax: CUSTOM_FONT_MAX,
    resolvePalette: () => resolveUiPalette(),
    apply: applyUiPreferences,
    setFontSize,
    setCustomFontSize,
    setThemePreset,
    setCustomColor,
    setDensity
  }
}
