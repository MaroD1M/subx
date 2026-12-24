<template>
  <UModal v-model:open="openModel" title="快速跳转" description="搜索页面或快捷操作" :ui="{ content: 'sm:max-w-xl' }">
    <template #body>
      <div class="space-y-3">
        <UInput
          ref="inputRef"
          v-model="query"
          icon="i-lucide-search"
          size="md"
          placeholder="搜索页面或操作…"
          class="w-full"
          aria-label="搜索页面或操作"
          @keydown="onInputKeydown"
        />
        <div role="listbox" aria-label="命令列表" class="max-h-[55dvh] space-y-1 overflow-y-auto pr-1 custom-scrollbar">
          <button
            v-for="(item, index) in filteredItems"
            :key="item.id"
            type="button"
            role="option"
            :aria-selected="index === activeIndex"
            class="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/50"
            :class="index === activeIndex
              ? 'bg-primary-50 text-primary-800 dark:bg-primary-950/40 dark:text-primary-200'
              : 'text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-900/60'"
            @mouseenter="activeIndex = index"
            @click="runCommand(item)"
          >
            <UIcon
              :name="item.icon"
              class="h-4 w-4 shrink-0"
              :class="index === activeIndex ? 'text-primary-600 dark:text-primary-300' : 'text-gray-500 dark:text-gray-400'"
            />
            <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
            <span v-if="item.hint" class="shrink-0 text-[11px] text-gray-500 dark:text-gray-400">{{ item.hint }}</span>
          </button>
          <div v-if="!filteredItems.length" class="app-empty py-8 text-center text-xs text-gray-500 dark:text-gray-400">
            没有匹配的页面或操作
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2 text-[11px] text-gray-500 dark:border-gray-800 dark:text-gray-400">
          <span>↑↓ 选择 · Enter 执行 · Esc 关闭</span>
          <span>Ctrl / Cmd + K</span>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useCommandPalette } from '../composables/useCommandPalette'
import { useSimpleMode } from '../composables/useSimpleMode'
import { useClientMode } from '../composables/useClientMode'

interface CommandItem {
  id: string
  label: string
  icon: string
  hint?: string
  keywords?: string
  to?: string
  run?: () => void | Promise<void>
}

const { open, close, toggle } = useCommandPalette()
const openModel = computed({
  get: () => open.value,
  set: (value: boolean) => { open.value = value }
})
const { navItems } = useNavigation()
const { simpleMode, toggleSimpleMode } = useSimpleMode()
const { authenticated, logout } = useAuth()
const { switchToTouch } = useClientMode()
const colorMode = useColorMode()
const query = ref('')
const activeIndex = ref(0)
const inputRef = ref<any>(null)

const allItems = computed<CommandItem[]>(() => {
  const pages: CommandItem[] = navItems.value.map((item: any) => ({
    id: `page:${item.to}`,
    label: `前往${item.label}`,
    icon: item.icon,
    hint: '页面',
    keywords: `${item.label} ${item.shortLabel || ''} ${item.to}`,
    to: item.to
  }))
  const actions: CommandItem[] = [
    {
      id: 'action:theme',
      label: colorMode.value === 'dark' ? '切换到浅色模式' : '切换到深色模式',
      icon: colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon',
      hint: '外观',
      keywords: 'theme dark light 深色 浅色 主题',
      run: () => { colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark' }
    },
    {
      id: 'action:simple-mode',
      label: simpleMode.value ? '切换到完整模式' : '切换到简洁模式',
      icon: 'i-lucide-wand-sparkles',
      hint: '界面',
      keywords: 'simple mode 简洁 完整 精简',
      run: () => toggleSimpleMode()
    },
    {
      id: 'action:touch',
      label: '打开触控端',
      icon: 'i-lucide-smartphone',
      hint: '界面',
      keywords: 'touch mobile tablet 触控 手机 平板',
      run: () => switchToTouch()
    },
    {
      id: 'action:github',
      label: '打开 GitHub 项目页',
      icon: 'i-lucide-github',
      hint: '外部链接',
      keywords: 'github 项目 源码',
      run: () => {
        if (typeof window !== 'undefined') window.open('https://github.com/MaroD1M/subx', '_blank', 'noopener,noreferrer')
      }
    }
  ]
  if (authenticated.value) {
    actions.push({
      id: 'action:logout',
      label: '退出登录',
      icon: 'i-lucide-log-out',
      hint: '账户',
      keywords: 'logout 登出 退出',
      run: () => logout()
    })
  }
  return [...pages, ...actions]
})

const filteredItems = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  if (!keyword) return allItems.value
  return allItems.value.filter(item => `${item.label} ${item.keywords || ''} ${item.hint || ''}`.toLowerCase().includes(keyword))
})

watch(query, () => { activeIndex.value = 0 })

watch(filteredItems, (items) => {
  if (!items.length) activeIndex.value = 0
  else if (activeIndex.value >= items.length) activeIndex.value = items.length - 1
})

watch(openModel, (isOpen) => {
  if (!isOpen) return
  query.value = ''
  activeIndex.value = 0
  void nextTick(() => {
    const target = inputRef.value?.inputRef ?? inputRef.value?.$el ?? inputRef.value
    target?.focus?.()
  })
})

function onInputKeydown(event: KeyboardEvent) {
  const items = filteredItems.value
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    if (items.length) activeIndex.value = (activeIndex.value + 1) % items.length
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    if (items.length) activeIndex.value = (activeIndex.value - 1 + items.length) % items.length
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const item = items[activeIndex.value]
    if (item) void runCommand(item)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

async function runCommand(item: CommandItem) {
  close()
  if (item.run) {
    await item.run()
    return
  }
  if (item.to) {
    await nextTick()
    await navigateTo(item.to)
  }
}

function onGlobalKeydown(event: KeyboardEvent) {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return
  if (event.key.toLowerCase() !== 'k') return
  event.preventDefault()
  toggle()
}

onMounted(() => window.addEventListener('keydown', onGlobalKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKeydown))
</script>
