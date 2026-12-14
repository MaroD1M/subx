import { computed, reactive, watch } from 'vue'

export type UiFontSize = 'compact' | 'standard' | 'comfortable' | 'custom'
export type UiThemePreset = 'teal' | 'blue' | 'indigo' | 'violet' | 'rose' | 'emerald' | 'amber' | 'custom'

export interface UiPreferences {
  fontSize: UiFontSize
  customFontPx: number
  themePreset: UiThemePreset
  customColor: string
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
const HEX_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

export const FONT_SIZE_OPTIONS: UiFontSizeOption[] = [
  { label: '紧凑', value: 'compact', rootPx: 15 },
  { label: '标准', value: 'standard', rootPx: 16 },
  { label: '舒适', value: 'comfortable', rootPx: 17 }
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
  customColor: '#14b8a6'
}

const preferences = reactive<UiPreferences>({ ...DEFAULT_PREFERENCES })

let initialized = false
let darkObserver: MutationObserver | null = null

function hasDom() {
  return typeof window !== 'undefined' && typeof document !== 'undefined'
}

function hasLocalStorage() {
  return hasDom() && typeof localStorage !== 'undefined'
}

function isFontSize(value: unknown): value is UiFontSize {
  return value === 'custom' || FONT_SIZE_OPTIONS.some(option => option.value === value)
}

function clampFontPx(value: unknown) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 16
  return Math.min(CUSTOM_FONT_MAX, Math.max(CUSTOM_FONT_MIN, Math.round(parsed)))
}

function isThemePreset(value: unknown): value is UiThemePreset {
  return value === 'custom' || THEME_PRESETS.some(preset => preset.value === value)
}

function isHex(value: unknown): value is string {
  return typeof value === 'string' && HEX_PATTERN.test(value.trim())
}

export function normalizeHex(value: string) {
  const hex = value.trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(hex)) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
  }
  return hex
}

function mix(base: string, target: string, basePercent: number) {
  return `color-mix(in srgb, ${base} ${basePercent}%, ${target})`
}

function buildCustomPalette(color: string): UiPalette {
  const base = normalizeHex(color)
  return {
    50: mix(base, 'white', 8),
    100: mix(base, 'white', 16),
    200: mix(base, 'white', 28),
    300: mix(base, 'white', 42),
    400: mix(base, 'white', 62),
    500: base,
    600: mix(base, 'black', 82),
    700: mix(base, 'black', 66),
    800: mix(base, 'black', 50),
    900: mix(base, 'black', 38),
    950: mix(base, 'black', 28)
  }
}

export function resolveUiPalette(source: UiPreferences = preferences): UiPalette {
  if (source.themePreset === 'custom' && isHex(source.customColor)) {
    return buildCustomPalette(source.customColor)
  }
  const preset = THEME_PRESETS.find(item => item.value === source.themePreset) ?? THEME_PRESETS[0]!
  return preset.palette
}

export const effectiveFontPx = computed(() => {
  if (preferences.fontSize === 'custom') return clampFontPx(preferences.customFontPx)
  return FONT_SIZE_OPTIONS.find(option => option.value === preferences.fontSize)?.rootPx ?? 16
})

export const effectiveThemeColor = computed(() => {
  if (preferences.themePreset === 'custom' && isHex(preferences.customColor)) {
    return normalizeHex(preferences.customColor)
  }
  return THEME_PRESETS.find(item => item.value === preferences.themePreset)?.color ?? THEME_PRESETS[0]!.color
})

function loadStoredPreferences() {
  if (!hasLocalStorage()) return
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (isFontSize(parsed?.fontSize)) preferences.fontSize = parsed.fontSize
    if (parsed?.customFontPx != null) preferences.customFontPx = clampFontPx(parsed.customFontPx)
    if (isThemePreset(parsed?.themePreset)) preferences.themePreset = parsed.themePreset
    if (isHex(parsed?.customColor)) preferences.customColor = normalizeHex(parsed.customColor)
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
      customColor: preferences.customColor
    }))
  } catch {
    // Ignore storage failures (private mode, quota, etc.).
  }
}

export function applyUiPreferences() {
  if (!hasDom()) return
  const root = document.documentElement
  root.style.fontSize = `${effectiveFontPx.value}px`

  const palette = resolveUiPalette()
  const isDark = root.classList.contains('dark')
  const primary = isDark ? palette[400] : palette[800]

  root.style.setProperty('--ui-primary', primary, 'important')
  root.style.setProperty('--app-primary', primary, 'important')
  root.style.setProperty('--ui-color-primary-500', palette[500], 'important')
  root.style.setProperty('--ui-color-primary-600', palette[600], 'important')
  root.style.setProperty('--ui-color-primary-700', palette[700], 'important')

  for (const [shade, value] of Object.entries(palette)) {
    root.style.setProperty(`--color-primary-${shade}`, value)
  }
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
  if (value === 'custom' && !isHex(preferences.customColor)) {
    preferences.customColor = effectiveThemeColor.value
  }
  preferences.themePreset = value
}

export function setCustomColor(value: string) {
  preferences.customColor = value
  if (isHex(value)) preferences.themePreset = 'custom'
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
    themePresets: THEME_PRESETS,
    effectiveColor: effectiveThemeColor,
    effectiveFontPx,
    customFontMin: CUSTOM_FONT_MIN,
    customFontMax: CUSTOM_FONT_MAX,
    resolvePalette: () => resolveUiPalette(),
    apply: applyUiPreferences,
    setFontSize,
    setCustomFontSize,
    setThemePreset,
    setCustomColor
  }
}
