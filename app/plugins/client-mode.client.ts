import {
  CLIENT_MODE_COOKIE,
  isTouchPath,
  mapDesktopPathToTouch,
  normalizeClientMode
} from '~~/shared/clientMode'

export default defineNuxtPlugin(() => {
  const route = useRoute()
  const modeCookie = useCookie<string | null>(CLIENT_MODE_COOKIE, {
    default: () => null,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365,
    path: '/'
  })
  if (normalizeClientMode(modeCookie.value)) return
  if (isTouchPath(route.path)) return
  const ua = String(navigator.userAgent || '')
  const ipadOS = /Macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1
  if (!ipadOS) return
  const target = mapDesktopPathToTouch(route.path, String(route.query.tab || ''))
  if (!target) return
  modeCookie.value = 'touch'
  void navigateTo({ path: target, query: route.query, hash: route.hash }, { replace: true })
})
