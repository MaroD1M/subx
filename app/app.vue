<template>
  <UApp>
    <NuxtLoadingIndicator color="var(--ui-primary)" :height="2" />
    <div :class="isHomePage ? 'h-dvh overflow-hidden' : 'min-h-screen'">
      <a
        v-if="!isLoginPage"
        href="#main-content"
        class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-700 focus:shadow-lg dark:focus:bg-gray-950 dark:focus:text-primary-300"
      >
        跳到主要内容
      </a>

      <div v-if="!isLoginPage" class="flex" :class="isHomePage ? 'h-full min-h-0' : 'min-h-screen'">
        <AppSidebar
          :collapsed="sidebarCollapsed"
          :app-version="appVersion"
          :latest-version="latestVersion"
          @toggle="toggleSidebar"
        />

        <div class="flex min-w-0 flex-1 flex-col" :class="isHomePage ? 'min-h-0' : ''">
          <header class="sticky top-0 z-40 shrink-0 border-b border-gray-200/80 bg-[var(--bg-canvas)] dark:border-gray-800 xl:hidden">
            <AppContainer class="flex h-14 items-center justify-between px-4 sm:px-6">
              <NuxtLink to="/" class="flex min-w-0 items-center gap-2" aria-label="SubX 首页">
                <BrandLogo class="h-8 w-8 rounded-lg" />
                <span class="app-text-brand text-lg font-bold">SubX</span>
                <span class="version-badge" :class="versionBadgeClass" :title="versionBadgeTitle">v{{ appVersion }}</span>
              </NuxtLink>
              <div class="flex items-center gap-1">
                <UButton v-if="authenticated" icon="i-lucide-log-out" variant="ghost" color="neutral" size="sm" title="登出" aria-label="登出" @click="handleLogout" />
                <UButton icon="i-lucide-github" variant="ghost" color="neutral" size="sm" aria-label="打开 GitHub 项目页" to="https://github.com/MaroD1M/subx" target="_blank" />
                <UButton
                  :icon="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
                  variant="ghost"
                  color="neutral"
                  size="sm"
                  :aria-label="colorMode.value === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
                  @click="colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'"
                />
              </div>
            </AppContainer>
          </header>

          <main id="main-content" ref="mainContent" tabindex="-1" class="app-main" :class="isHomePage ? 'min-h-0 overflow-hidden' : ''">
            <NuxtPage />
          </main>
        </div>

        <MobileNav />
      </div>

      <main v-else id="main-content" ref="mainContent" tabindex="-1" class="min-h-screen w-full">
        <NuxtPage />
      </main>

      <AppConfirmDialog />
      <UToaster />
    </div>
  </UApp>
</template>

<script setup>
const colorMode = useColorMode()
const { logout, authenticated } = useAuth()
const route = useRoute()
const mainContent = ref(null)

const isLoginPage = computed(() => route.path === '/login' || route.path === '/login/')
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
  if (isHomePage.value) mainContent.value?.scrollTo?.({ top: 0 })
  else window.scrollTo({ top: 0 })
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
