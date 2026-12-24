<template>
  <UApp>
    <NuxtLoadingIndicator color="var(--ui-primary)" :height="2" />
    <div :class="isTouchPage ? 'min-h-dvh' : (isHomePage ? 'min-h-dvh lg:h-dvh lg:overflow-hidden' : 'min-h-dvh')">
      <a
        v-if="!isLoginPage && !isTouchPage"
        href="#main-content"
        class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-700 focus:shadow-lg dark:focus:bg-gray-950 dark:focus:text-primary-300"
      >
        跳到主要内容
      </a>

      <NuxtPage v-if="isTouchPage" />

      <template v-else>
      <div v-if="!isLoginPage" class="flex" :class="isHomePage ? 'min-h-dvh lg:h-full lg:min-h-0' : 'min-h-dvh'">
        <AppSidebar
          :collapsed="sidebarCollapsed"
          :app-version="appVersion"
          :latest-version="latestVersion"
          @toggle="toggleSidebar"
        />

        <div class="flex min-w-0 flex-1 flex-col" :class="isHomePage ? 'min-h-0' : ''">
          <header class="app-header sticky top-0 z-40 shrink-0 border-b border-gray-200/80 bg-[var(--bg-canvas)] pt-[env(safe-area-inset-top)] dark:border-gray-800 lg:hidden">
            <AppContainer class="flex h-14 items-center justify-between px-4 sm:px-6">
              <NuxtLink to="/" class="flex min-w-0 items-center gap-2" aria-label="SubX 首页">
                <BrandLogo class="h-8 w-8 rounded-lg" />
                <span class="app-text-brand text-lg font-bold">SubX</span>
                <span class="version-badge hidden min-[380px]:inline-flex" :class="versionBadgeClass" :title="versionBadgeTitle">v{{ appVersion }}</span>
              </NuxtLink>
              <div class="flex items-center gap-1">
                <UButton icon="i-lucide-smartphone" label="触控端" color="primary" variant="soft" size="sm" class="px-2" aria-label="切换到触控端" title="切换到触控端" @click="switchToTouch" />
                <UButton icon="i-lucide-search" variant="ghost" color="neutral" size="sm" title="快速跳转 (Ctrl/Cmd+K)" aria-label="快速跳转" @click="openCommandPalette" />
                <UButton
                  :icon="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
                  variant="ghost"
                  color="neutral"
                  size="sm"
                  :aria-label="colorMode.value === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
                  @click="colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'"
                />
                <UDropdownMenu :items="mobileMenuItems" :content="{ align: 'end' }" size="sm">
                  <UButton icon="i-lucide-ellipsis" variant="ghost" color="neutral" size="sm" title="更多操作" aria-label="更多操作" />
                </UDropdownMenu>
              </div>
            </AppContainer>
          </header>

          <main id="main-content" ref="mainContent" tabindex="-1" class="app-main" :class="isHomePage ? 'lg:min-h-0 lg:overflow-hidden' : ''">
            <DesktopFeatureNotice />
            <NuxtPage />
          </main>
        </div>

        <MobileNav />
      </div>

      <main v-else id="main-content" ref="mainContent" tabindex="-1" class="min-h-dvh w-full">
        <NuxtPage />
      </main>
      </template>

      <AppCommandPalette v-if="!isLoginPage && !isTouchPage" />
      <AppConfirmDialog />
      <UToaster />
    </div>
  </UApp>
</template>

<script setup>
import { useSimpleMode } from './composables/useSimpleMode'
import { useCommandPalette } from './composables/useCommandPalette'
import { useClientMode } from './composables/useClientMode'

const colorMode = useColorMode()
const { logout, authenticated } = useAuth()
const route = useRoute()
const mainContent = ref(null)
const { simpleMode, toggleSimpleMode } = useSimpleMode()
const { show: openCommandPalette } = useCommandPalette()
const { switchToTouch } = useClientMode()

const mobileMenuItems = computed(() => {
  const items = [
    {
      label: simpleMode.value ? '切换到完整模式' : '切换到简洁模式',
      icon: 'i-lucide-wand-sparkles',
      onSelect: () => toggleSimpleMode()
    },
    {
      label: '打开触控端',
      icon: 'i-lucide-smartphone',
      onSelect: () => { void switchToTouch() }
    },
    {
      label: '打开 GitHub 项目页',
      icon: 'i-lucide-github',
      onSelect: () => {
        if (typeof window !== 'undefined') window.open('https://github.com/MaroD1M/subx', '_blank', 'noopener,noreferrer')
      }
    }
  ]
  if (authenticated.value) {
    items.push({ type: 'separator' })
    items.push({
      label: '退出登录',
      icon: 'i-lucide-log-out',
      color: 'error',
      onSelect: () => { void handleLogout() }
    })
  }
  return items
})

const isLoginPage = computed(() => route.path === '/login' || route.path === '/login/')
const isTouchPage = computed(() => route.path === '/touch' || route.path.startsWith('/touch/'))
const isHomePage = computed(() => route.path === '/' || route.path === '')
const sidebarCollapsed = useCookie('subx-sidebar-collapsed', {
  default: () => false,
  sameSite: 'lax',
  maxAge: 60 * 60 * 24 * 365
})
const runtimeConfig = useRuntimeConfig()
const appVersion = runtimeConfig.public.appVersion
const latestVersion = ref('')

const versionBadgeClass = computed(() => {
  if (!latestVersion.value) return 'version-err'
  return latestVersion.value === appVersion ? 'version-ok' : 'version-stale'
})

const versionBadgeTitle = computed(() => {
  if (!latestVersion.value) return '版本检查不可用'
  return latestVersion.value === appVersion ? '已是最新版' : `有新版本 v${latestVersion.value}`
})

function toggleSidebar() {
  sidebarCollapsed.value = !sidebarCollapsed.value
}

const LATEST_VERSION_CACHE_KEY = 'subx:latest-version'
const LATEST_VERSION_TTL = 6 * 60 * 60 * 1000

async function loadLatestVersion() {
  try {
    const raw = localStorage.getItem(LATEST_VERSION_CACHE_KEY)
    if (raw) {
      const cached = JSON.parse(raw)
      if (cached?.version && Date.now() - Number(cached.at || 0) < LATEST_VERSION_TTL) {
        latestVersion.value = String(cached.version)
        return
      }
    }
  } catch { /* ignore cache failures */ }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    const res = await fetch('https://api.github.com/repos/MaroD1M/subx/tags?per_page=1', {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal
    })
    clearTimeout(timer)
    if (res.ok) {
      const data = await res.json()
      if (Array.isArray(data) && data.length) {
        const version = String(data[0].name || '').replace(/^v/, '')
        latestVersion.value = version
        try {
          localStorage.setItem(LATEST_VERSION_CACHE_KEY, JSON.stringify({ version, at: Date.now() }))
        } catch { /* ignore storage failures */ }
      }
    }
  } catch { /* ignore — network unavailable */ }
}

onMounted(() => {
  const run = () => { void loadLatestVersion() }
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    window.requestIdleCallback(run, { timeout: 3000 })
  } else {
    window.setTimeout(run, 1500)
  }
})

watch(() => route.path, async (to, from) => {
  if (!from || to === from || !import.meta.client) return
  await nextTick()
  if (isHomePage.value && typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1024px)').matches) {
    mainContent.value?.scrollTo?.({ top: 0 })
  } else {
    window.scrollTo({ top: 0 })
  }
  mainContent.value?.focus({ preventScroll: true })
})

watch(sidebarCollapsed, (value) => {
  if (!import.meta.client) return
  try {
    localStorage.setItem('subx-sidebar-collapsed', value ? '1' : '0')
  } catch { /* ignore storage failures */ }
})

onMounted(() => {
  window.addEventListener('storage', (event) => {
    if (event.key !== 'subx-sidebar-collapsed') return
    const next = event.newValue === '1'
    if (next !== sidebarCollapsed.value) sidebarCollapsed.value = next
  })
})

const fallbackTitle = computed(() => {
  const path = route.path.replace(/\/$/, '') || '/'

  if (path === '/') return '首页 - SubX'
  if (path === '/login') return '身份验证 - SubX'
  if (path === '/history') return '翻译历史 - SubX'
  if (path === '/media-libraries') return '媒体库管理 - SubX'
  if (path === '/automation') return '自动化 - SubX'
  if (/^\/review\/[^/]+$/.test(path)) return '字幕核对 - SubX'
  if (/^\/task\/[^/]+$/.test(path)) return '翻译任务详情 - SubX'
  return 'SubX - 自动化视频字幕提取与翻译工具'
})

const { activeBrandColor, activeFaviconHref, activeAppleTouchHref } = useUiPreferences()

useHead(() => ({
  titleTemplate: (title) => title || fallbackTitle.value,
  link: [
    { key: 'subx-favicon-svg', rel: 'icon', type: 'image/svg+xml', href: activeFaviconHref.value },
    { key: 'subx-apple-touch-icon', rel: 'apple-touch-icon', href: activeAppleTouchHref.value }
  ],
  meta: [
    { key: 'subx-theme-color', name: 'theme-color', content: activeBrandColor.value }
  ]
}))

async function handleLogout() {
  await logout()
}
</script>
