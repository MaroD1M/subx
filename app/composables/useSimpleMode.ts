import { watch } from 'vue'

const SIMPLE_MODE_STORAGE_KEY = 'subx:simple-mode'
const SIMPLE_MODE_COOKIE_KEY = 'subx-simple-mode'

function readStoredSimpleMode() {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false
  try {
    const stored = localStorage.getItem(SIMPLE_MODE_STORAGE_KEY)
    return stored === 'true' || stored === '1'
  } catch {
    return false
  }
}

export function useSimpleMode() {
  const simpleMode = useState<boolean>('ui:simple-mode', () => false)
  const cookie = useCookie<boolean>(SIMPLE_MODE_COOKIE_KEY, {
    default: () => false,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365
  })
  const initialized = useState<boolean>('ui:simple-mode-init', () => false)

  if (!initialized.value) {
    initialized.value = true
    if (import.meta.client && !document.cookie.includes(`${SIMPLE_MODE_COOKIE_KEY}=`)) {
      if (readStoredSimpleMode()) cookie.value = true
    }
    simpleMode.value = Boolean(cookie.value)
    if (import.meta.client) {
      watch(simpleMode, (value) => {
        cookie.value = value
        try { localStorage.setItem(SIMPLE_MODE_STORAGE_KEY, String(value)) } catch { /* ignore storage failures */ }
      }, { flush: 'sync' })
      window.addEventListener('storage', (event) => {
        if (event.key !== SIMPLE_MODE_STORAGE_KEY) return
        const next = event.newValue === 'true' || event.newValue === '1'
        if (next !== simpleMode.value) simpleMode.value = next
      })
    }
  }

  function setSimpleMode(value: boolean) {
    simpleMode.value = Boolean(value)
  }

  function toggleSimpleMode() {
    simpleMode.value = !simpleMode.value
  }

  return { simpleMode, toggleSimpleMode, setSimpleMode }
}
