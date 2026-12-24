import {
  CLIENT_MODE_COOKIE,
  CLIENT_MODE_MAX_AGE,
  cleanModeQuery,
  detectMobileRequestHeaders,
  detectMobileUserAgent,
  hasModeQuery,
  isTouchPath,
  mapDesktopPathToTouch,
  mapTouchPathToDesktop,
  normalizeClientMode,
  queryClientMode
} from '~~/shared/clientMode'

function isClientTouchDevice() {
  if (typeof navigator === 'undefined') return false
  const ua = String(navigator.userAgent || '')
  if (detectMobileUserAgent(ua)) return true
  // iPadOS 的 Safari 默认使用 Macintosh UA，需要结合触控点数识别。
  return /Macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1
}

function isTouchDevice() {
  if (import.meta.server) {
    return detectMobileRequestHeaders(useRequestHeaders(['user-agent', 'sec-ch-ua-mobile']))
  }
  return isClientTouchDevice()
}

function touchTargetQuery(target: string, query: Record<string, any>) {
  const next: Record<string, any> = { ...query }
  if (target === '/touch/settings') delete next.tab
  return next
}

function withDesktopTarget(target: string, cleanQuery: Record<string, unknown>) {
  const [pathAndSearch = '/', search = ''] = target.split('?')
  const query: Record<string, any> = { ...cleanQuery }
  for (const [key, value] of new URLSearchParams(search).entries()) {
    if (!(key in query)) query[key] = value
  }
  return { path: pathAndSearch || '/', query: query as Record<string, any> }
}

export default defineNuxtRouteMiddleware((to) => {
  const modeCookie = useCookie<string | null>(CLIENT_MODE_COOKIE, {
    default: () => null,
    sameSite: 'lax',
    maxAge: CLIENT_MODE_MAX_AGE,
    path: '/'
  })
  const forced = queryClientMode(to.query)
  const cleanQuery = cleanModeQuery(to.query) as Record<string, any>

  if (forced) {
    modeCookie.value = forced
    if (forced === 'touch') {
      if (isTouchPath(to.path)) {
        if (hasModeQuery(to.query)) {
          return navigateTo({ path: to.path, query: cleanQuery, hash: to.hash }, { redirectCode: 302, replace: true })
        }
        return
      }
      const target = mapDesktopPathToTouch(to.path, String(to.query.tab || '')) || '/touch'
      return navigateTo({ path: target, query: touchTargetQuery(target, cleanQuery), hash: to.hash }, { redirectCode: 302, replace: true })
    }
    if (!isTouchPath(to.path)) {
      if (hasModeQuery(to.query)) {
        return navigateTo({ path: to.path, query: cleanQuery, hash: to.hash }, { redirectCode: 302, replace: true })
      }
      return
    }
    const desktopTarget = mapTouchPathToDesktop(to.path)
    const target = desktopTarget ? withDesktopTarget(desktopTarget, cleanQuery) : { path: '/', query: cleanQuery }
    return navigateTo({ ...target, hash: to.hash } as any, { redirectCode: 302, replace: true })
  }

  if (isTouchPath(to.path)) return
  const stored = normalizeClientMode(modeCookie.value)
  if (stored === 'desktop') return

  const target = mapDesktopPathToTouch(to.path, String(to.query.tab || ''))
  if (!target) return

  if (stored === 'touch') {
    return navigateTo({ path: target, query: touchTargetQuery(target, to.query as Record<string, any>), hash: to.hash }, { redirectCode: 302, replace: true })
  }

  if (!isTouchDevice()) return
  modeCookie.value = 'touch'
  return navigateTo({ path: target, query: touchTargetQuery(target, to.query as Record<string, any>), hash: to.hash }, { redirectCode: 302, replace: true })
})
