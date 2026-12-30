<template>
  <div class="min-h-dvh bg-[var(--bg-canvas)] text-gray-900 dark:text-gray-100">
    <a
      href="#touch-main"
      class="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-700 focus:shadow-lg dark:focus:bg-gray-950 dark:focus:text-primary-300"
    >
      跳到主要内容
    </a>

    <header class="sticky top-0 z-40 border-b border-[color:var(--border-subtle)] bg-[var(--surface-raised)]/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div class="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-3 px-4 md:max-w-5xl lg:max-w-6xl">
        <NuxtLink to="/touch" class="flex min-w-0 items-center gap-2" aria-label="SubX 触控端首页">
          <BrandLogo class="h-8 w-8 shrink-0 rounded-lg" />
          <span class="truncate text-lg font-bold app-text-brand">SubX</span>
          <span class="app-pill app-pill-primary shrink-0">触控端</span>
        </NuxtLink>
        <UButton
          icon="i-lucide-monitor"
          label="桌面版"
          color="neutral"
          variant="ghost"
          size="sm"
          class="shrink-0"
          aria-label="切换到桌面版"
          @click="switchToDesktop"
        />
      </div>
    </header>

    <main id="touch-main" tabindex="-1" class="touch-main mx-auto w-full max-w-3xl px-4 pb-[calc(6.25rem+env(safe-area-inset-bottom))] pt-4 md:max-w-5xl lg:max-w-6xl">
      <NuxtPage />
    </main>

    <nav
      aria-label="触控端主导航"
      class="fixed inset-x-0 bottom-0 z-40 border-t border-[color:var(--border-subtle)] bg-[var(--surface-raised)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <div class="mx-auto grid max-w-3xl grid-cols-3 gap-1 px-2 py-1 md:max-w-5xl lg:max-w-6xl">
        <NuxtLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          :aria-current="isActive(item.to) ? 'page' : undefined"
          class="flex min-h-[60px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[12px] font-medium transition-colors active:bg-gray-100 dark:active:bg-gray-800/70"
          :class="isActive(item.to) ? 'text-primary-700 dark:text-primary-300' : 'text-gray-500 dark:text-gray-400'"
        >
          <span class="flex h-7 w-10 items-center justify-center rounded-lg" :class="isActive(item.to) ? 'bg-primary-50 dark:bg-primary-500/10' : ''">
            <UIcon :name="item.icon" class="h-5 w-5" />
          </span>
          <span>{{ item.label }}</span>
        </NuxtLink>
      </div>
    </nav>
  </div>
</template>

<script setup lang="ts">
import { useClientMode } from '../composables/useClientMode'

const route = useRoute()
const { switchToDesktop } = useClientMode()

const navItems = [
  { label: '文件', icon: 'i-lucide-file-video-2', to: '/touch' },
  { label: '历史', icon: 'i-lucide-history', to: '/touch/history' },
  { label: '设置', icon: 'i-lucide-settings', to: '/touch/settings' }
]

function isActive(path: string) {
  if (path === '/touch') return route.path === '/touch' || route.path === '/touch/' || route.path.startsWith('/touch/configure')
  if (path === '/touch/history') {
    return route.path.startsWith('/touch/history') || route.path.startsWith('/touch/task') || route.path.startsWith('/touch/review')
  }
  return route.path.startsWith(path)
}
</script>
