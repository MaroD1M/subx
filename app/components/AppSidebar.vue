<template>
  <aside
    class="sticky top-0 z-40 hidden h-screen shrink-0 flex-col border-r border-[color:var(--border-soft)] bg-[var(--surface-strong)] transition-[width] duration-150 lg:flex"
    :class="rail ? 'w-16' : 'w-[240px]'"
  >
    <div class="flex h-14 shrink-0 items-center border-b border-[color:var(--border-soft)]" :class="rail ? 'justify-center px-2' : 'px-3'">
      <NuxtLink
        to="/"
        class="flex min-w-0 items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/50"
        :class="rail ? 'justify-center' : ''"
        aria-label="SubX 首页"
      >
        <BrandLogo class="h-8 w-8 shrink-0 rounded-lg" />
        <span v-if="!rail" class="app-text-brand truncate text-lg font-bold">SubX</span>
      </NuxtLink>
      <UButton
        v-if="!rail"
        icon="i-lucide-panel-left-close"
        variant="ghost"
        color="neutral"
        size="sm"
        class="ml-auto h-8 w-8 p-0"
        title="收起侧栏"
        aria-label="收起侧栏"
        @click="emit('toggle')"
      />
    </div>

    <nav class="min-h-0 flex-1 overflow-y-auto px-2 py-3" aria-label="主导航">
      <div class="space-y-0.5">
        <button
          type="button"
          class="group flex w-full items-center rounded-lg text-sm leading-6 font-medium text-gray-500 transition-colors hover:bg-gray-100/70 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/50 dark:text-gray-400 dark:hover:bg-gray-800/60 dark:hover:text-gray-100"
          :class="rail ? 'justify-center py-2' : 'gap-2.5 px-3 py-2'"
          :title="'快速跳转（Ctrl/Cmd + K）'"
          aria-label="快速跳转"
          @click="openPalette"
        >
          <UIcon name="i-lucide-search" class="h-[18px] w-[18px] shrink-0" />
          <span v-if="!rail" class="truncate">快速跳转</span>
          <kbd v-if="!rail" class="ml-auto rounded border border-gray-200 bg-white/70 px-1.5 py-0.5 text-[10px] font-medium text-gray-500 dark:border-gray-700 dark:bg-gray-900/60 dark:text-gray-400">⌘K</kbd>
        </button>
        <div class="my-2 h-px bg-[var(--border-subtle)]" aria-hidden="true" />
        <NuxtLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          prefetch-on="interaction"
          :title="item.label"
          :aria-label="item.label"
          class="group flex items-center rounded-lg text-sm leading-6 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/50"
          :class="[
            rail ? 'justify-center py-2' : 'gap-2.5 px-3 py-2',
            isActive(item.to)
              ? 'bg-primary-50 font-semibold text-primary-700 dark:bg-primary-500/10 dark:text-primary-300'
              : 'font-medium text-gray-600 hover:bg-gray-100/70 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800/60 dark:hover:text-gray-100'
          ]"
          :aria-current="isActive(item.to) ? 'page' : undefined"
        >
          <UIcon :name="item.icon" class="h-[18px] w-[18px] shrink-0" />
          <span v-if="!rail" class="truncate">{{ item.label }}</span>
        </NuxtLink>
      </div>
    </nav>

    <div class="shrink-0 border-t border-[color:var(--border-soft)] p-2">
      <div v-if="!rail" class="mb-2 flex items-center justify-between gap-2 px-1">
        <span class="version-badge" :class="versionClass" :title="versionTitle">v{{ appVersion }}</span>
        <NuxtLink
          to="/settings?tab=appearance"
          class="text-[12px] font-medium text-gray-500 transition-colors hover:text-primary-700 dark:text-gray-400 dark:hover:text-primary-300"
          title="外观与密度设置"
        >
          外观
        </NuxtLink>
      </div>
      <div :class="rail ? 'flex flex-col items-center gap-1' : 'flex items-center gap-1'">
        <UButton
          :icon="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
          :label="rail ? undefined : (colorMode.value === 'dark' ? '浅色模式' : '深色模式')"
          variant="ghost"
          color="neutral"
          size="sm"
          class="min-w-0"
          :class="rail ? 'w-full justify-center' : 'flex-1 justify-start'"
          :title="colorMode.value === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
          :aria-label="colorMode.value === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
          @click="colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'"
        />
        <UDropdownMenu
          :items="footerMenuItems"
          :content="{ side: rail ? 'right' : 'top', align: rail ? 'start' : 'end' }"
          size="sm"
        >
          <UButton
            icon="i-lucide-ellipsis"
            :label="rail ? undefined : '更多'"
            variant="ghost"
            color="neutral"
            size="sm"
            class="min-w-0"
            :class="rail ? 'w-full justify-center' : 'flex-1 justify-start'"
            title="更多侧栏操作"
            aria-label="更多侧栏操作"
          />
        </UDropdownMenu>
        <UButton
          v-if="collapsed"
          icon="i-lucide-panel-left-open"
          variant="ghost"
          color="neutral"
          size="sm"
          class="hidden w-full justify-center xl:inline-flex"
          title="展开侧栏"
          aria-label="展开侧栏"
          @click="emit('toggle')"
        />
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { useSimpleMode } from '../composables/useSimpleMode'
import { useCommandPalette } from '../composables/useCommandPalette'
import { useClientMode } from '../composables/useClientMode'

const props = defineProps<{
  collapsed: boolean
  appVersion: string
  latestVersion?: string
}>()

const emit = defineEmits<{
  toggle: []
}>()

const colorMode = useColorMode()
const { navItems, isActive } = useNavigation()
const { simpleMode, toggleSimpleMode } = useSimpleMode()
const { authenticated, logout } = useAuth()
const { show: openPalette } = useCommandPalette()
const { switchToTouch } = useClientMode()
const isWide = ref(true)
let mediaQuery: MediaQueryList | null = null

const rail = computed(() => props.collapsed || !isWide.value)

const versionTitle = computed(() => {
  if (!props.latestVersion) return '版本检查不可用'
  return props.latestVersion === props.appVersion ? '已是最新版' : `有新版本 v${props.latestVersion}`
})

const versionClass = computed(() => {
  if (!props.latestVersion) return 'version-err'
  return props.latestVersion === props.appVersion ? 'version-ok' : 'version-stale'
})

const footerMenuItems = computed<any[]>(() => {
  const items: any[] = [
    {
      label: simpleMode.value ? '切换到完整模式' : '切换到简洁模式',
      icon: 'i-lucide-wand-sparkles',
      onSelect: () => toggleSimpleMode()
    },
    { type: 'separator' },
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
    items.push({
      label: '退出登录',
      icon: 'i-lucide-log-out',
      color: 'error',
      onSelect: () => { void handleLogout() }
    })
  }
  return items
})

function syncWidth() {
  isWide.value = mediaQuery ? mediaQuery.matches : true
}

onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  mediaQuery = window.matchMedia('(min-width: 1280px)')
  syncWidth()
  mediaQuery.addEventListener?.('change', syncWidth)
})

onBeforeUnmount(() => {
  mediaQuery?.removeEventListener?.('change', syncWidth)
  mediaQuery = null
})

async function handleLogout() {
  await logout()
}
</script>
