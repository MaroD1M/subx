<template>
  <nav aria-label="主导航" class="fixed inset-x-0 bottom-0 z-50 border-t border-[color:var(--border-soft)] bg-[var(--surface-strong)] px-1.5 pb-[env(safe-area-inset-bottom)] lg:hidden" @keydown.esc="closeMenu()">
    <div class="mx-auto grid max-w-xl gap-0.5 py-1" :style="{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }">
      <NuxtLink
        v-for="item in primaryItems"
        :key="item.to"
        :to="item.to"
        prefetch-on="interaction"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        class="relative flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[12px] font-medium leading-4 transition-colors active:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/50 dark:active:bg-gray-800/70"
        :class="isActive(item.to) ? 'text-primary-700 dark:text-primary-300' : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'"
      >
        <span
          class="flex h-6 w-8 items-center justify-center rounded-md"
          :class="isActive(item.to) ? 'bg-primary-50 dark:bg-primary-500/10' : ''"
        >
          <UIcon :name="item.icon" class="h-5 w-5" />
        </span>
        <span class="max-w-full truncate whitespace-nowrap">{{ item.shortLabel || item.label }}</span>
      </NuxtLink>

      <button
        ref="triggerRef"
        type="button"
        :aria-current="overflowActive ? 'page' : undefined"
        :aria-expanded="moreOpen"
        aria-controls="mobile-more-menu"
        aria-haspopup="menu"
        aria-label="更多导航"
        class="relative flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[12px] font-medium leading-4 transition-colors active:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/50 dark:active:bg-gray-800/70"
        :class="overflowActive ? 'text-primary-700 dark:text-primary-300' : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'"
        @click="toggleMenu"
        @keydown.down.prevent="openMenu"
      >
        <span class="flex h-6 w-8 items-center justify-center rounded-md" :class="overflowActive ? 'bg-primary-50 dark:bg-primary-500/10' : ''">
          <UIcon name="i-lucide-ellipsis" class="h-5 w-5" />
        </span>
        <span class="max-w-full truncate whitespace-nowrap">更多</span>
      </button>

      <div v-if="moreOpen" class="fixed inset-0 z-50 bg-gray-950/10" aria-hidden="true" @click="closeMenu(false)" />
      <div
        v-if="moreOpen"
        id="mobile-more-menu"
        role="menu"
        aria-label="更多导航"
        class="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[60] max-h-[60dvh] space-y-0.5 overflow-y-auto rounded-xl border border-[color:var(--border-soft)] bg-[var(--surface-strong)] p-1 shadow-2xl"
        @keydown="onMenuKeydown"
      >
        <NuxtLink
          v-for="(item, index) in overflowItems"
          :key="item.to"
          :ref="element => setMenuItemRef(element, index)"
          :to="item.to"
          prefetch-on="interaction"
          role="menuitem"
          :aria-current="isActive(item.to) ? 'page' : undefined"
          class="flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/50"
          :class="isActive(item.to) ? 'bg-primary-50 text-primary-700 dark:bg-primary-500/10 dark:text-primary-300' : 'text-gray-600 hover:bg-gray-100/70 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800/60 dark:hover:text-gray-100'"
          @click="closeMenu(false)"
        >
          <UIcon :name="item.icon" class="h-[18px] w-[18px] shrink-0" />
          <span class="truncate">{{ item.label }}</span>
        </NuxtLink>
      </div>
    </div>
  </nav>
</template>

<script setup lang="ts">
const route = useRoute()
const { navItems: items, isActive } = useNavigation()
const moreOpen = ref(false)
const triggerRef = ref<HTMLButtonElement | null>(null)
const menuItemRefs = ref<HTMLElement[]>([])

watch(() => route.fullPath, () => closeMenu(false))

function setMenuItemRef(element: any, index: number) {
  const node = element?.$el ?? element
  if (node instanceof HTMLElement) menuItemRefs.value[index] = node
}

async function openMenu() {
  if (moreOpen.value) return
  moreOpen.value = true
  await nextTick()
  menuItemRefs.value[0]?.focus()
}

function closeMenu(restoreFocus = true) {
  if (!moreOpen.value) return
  moreOpen.value = false
  if (restoreFocus) void nextTick(() => triggerRef.value?.focus())
}

function toggleMenu() {
  if (moreOpen.value) closeMenu()
  else void openMenu()
}

function onMenuKeydown(event: KeyboardEvent) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  if (!menuItemRefs.value.length) return
  event.preventDefault()
  const current = menuItemRefs.value.findIndex(item => item === document.activeElement)
  let next = current
  if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = menuItemRefs.value.length - 1
  else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % menuItemRefs.value.length
  else if (event.key === 'ArrowUp') next = current < 0 ? menuItemRefs.value.length - 1 : (current - 1 + menuItemRefs.value.length) % menuItemRefs.value.length
  menuItemRefs.value[next]?.focus()
}
const PRIMARY_ROUTES = ['/', '/history', '/media-libraries', '/coverage']
const primaryItems = computed(() => {
  if (items.value.length <= 5) return items.value
  const preferred = PRIMARY_ROUTES
    .map(path => items.value.find(item => item.to === path))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
  return preferred.slice(0, 4)
})
const overflowItems = computed(() => {
  if (items.value.length <= 5) return []
  const primaryRoutes = new Set(primaryItems.value.map(item => item.to))
  return items.value.filter(item => !primaryRoutes.has(item.to))
})
const overflowActive = computed(() => overflowItems.value.some(item => isActive(item.to)))
const columnCount = computed(() => primaryItems.value.length + (overflowItems.value.length ? 1 : 0))
</script>
