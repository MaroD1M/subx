import { computed } from 'vue'
import { CLIENT_MODE_COOKIE, CLIENT_MODE_MAX_AGE, normalizeClientMode, type ClientMode } from '~~/shared/clientMode'

export function useClientMode() {
  const cookie = useCookie<ClientMode | null>(CLIENT_MODE_COOKIE, {
    default: () => null,
    sameSite: 'lax',
    maxAge: CLIENT_MODE_MAX_AGE,
    path: '/'
  })
  const mode = computed(() => normalizeClientMode(cookie.value))

  function setMode(value: ClientMode | null) {
    cookie.value = value
  }

  function switchToTouch() {
    cookie.value = 'touch'
    return navigateTo('/touch')
  }

  function switchToDesktop() {
    cookie.value = 'desktop'
    return navigateTo('/')
  }

  function resetAuto() {
    cookie.value = null
  }

  return { mode, setMode, switchToTouch, switchToDesktop, resetAuto }
}
