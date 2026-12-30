<template>
  <div class="space-y-4">
    <TouchPageHeader
      title="触控端设置"
      description="外观设置保存在此设备浏览器；完整服务配置请进入高级设置"
      hide-back
    />

    <section class="touch-section space-y-4">
      <h2 class="app-section-title">外观</h2>
      <TouchToggle
        :model-value="isDark"
        label="深色模式"
        description="跟随当前设备显示深色背景，夜间更护眼"
        @update:model-value="isDark = $event"
      />

      <div class="space-y-2">
        <p class="text-xs font-medium text-gray-600 dark:text-gray-300">字体大小</p>
        <TouchSegmented
          :model-value="preferences.fontSize === 'custom' ? '' : preferences.fontSize"
          :items="fontSizeItems"
          label="字体大小"
          @update:model-value="onFontPreset"
        />
        <div class="flex items-center gap-3 pt-1">
          <span class="text-xs tabular-nums text-gray-500 dark:text-gray-400">{{ customFontMin }}px</span>
          <input
            type="range"
            :min="customFontMin"
            :max="customFontMax"
            step="1"
            :value="effectiveFontPx"
            class="h-11 min-w-0 flex-1 cursor-pointer accent-primary-600"
            aria-label="自定义字体大小"
            @input="setCustomFontSize(($event.target as HTMLInputElement).value)"
          >
          <span class="w-10 shrink-0 text-right text-xs font-semibold tabular-nums text-gray-700 dark:text-gray-200">{{ effectiveFontPx }}px</span>
        </div>
      </div>

      <div class="space-y-2">
        <p class="text-xs font-medium text-gray-600 dark:text-gray-300">界面密度</p>
        <TouchSegmented
          :model-value="preferences.density"
          :items="densityItems"
          label="界面密度"
          @update:model-value="onDensityChange"
        />
        <p class="app-caption">{{ currentDensityDescription }}</p>
      </div>

      <div class="space-y-2">
        <p class="text-xs font-medium text-gray-600 dark:text-gray-300">主题色</p>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="主题色预设">
          <button
            v-for="preset in themePresets"
            :key="preset.value"
            type="button"
            :aria-pressed="preferences.themePreset === preset.value"
            :aria-label="`主题色：${preset.label}`"
            class="flex min-h-12 items-center gap-2.5 rounded-xl border px-3 text-left text-sm font-medium transition-colors"
            :class="preferences.themePreset === preset.value
              ? 'border-primary-500 bg-primary-50 text-primary-800 dark:border-primary-400 dark:bg-primary-950/40 dark:text-primary-200'
              : 'border-[color:var(--border-soft)] bg-[var(--surface-raised)] text-gray-700 dark:text-gray-200'"
            @click="setThemePreset(preset.value)"
          >
            <span class="h-5 w-5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20" :style="{ backgroundColor: preset.color }" />
            <span class="truncate">{{ preset.label }}</span>
          </button>
          <button
            type="button"
            :aria-pressed="preferences.themePreset === 'custom'"
            aria-label="主题色：自定义"
            class="flex min-h-12 items-center gap-2.5 rounded-xl border px-3 text-left text-sm font-medium transition-colors"
            :class="preferences.themePreset === 'custom'
              ? 'border-primary-500 bg-primary-50 text-primary-800 dark:border-primary-400 dark:bg-primary-950/40 dark:text-primary-200'
              : 'border-[color:var(--border-soft)] bg-[var(--surface-raised)] text-gray-700 dark:text-gray-200'"
            @click="setThemePreset('custom')"
          >
            <span class="h-5 w-5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20" :style="{ backgroundColor: customColorValue }" />
            <span class="truncate">自定义</span>
          </button>
        </div>
        <div class="flex items-center gap-2 pt-0.5">
          <input
            type="color"
            :value="customColorValue"
            class="h-12 w-14 shrink-0 cursor-pointer rounded-xl border border-[color:var(--border-soft)] bg-transparent p-1"
            aria-label="选择自定义主题色"
            @input="onCustomColor(($event.target as HTMLInputElement).value)"
          >
          <span class="app-caption">{{ customColorValue.toUpperCase() }}</span>
        </div>
      </div>
    </section>

    <section class="touch-section space-y-3">
      <div>
        <h2 class="app-section-title">手机端已保留</h2>
        <p class="app-caption mt-1">常用与应急流程已针对触控优化，可独立完成字幕任务。</p>
      </div>
      <div class="flex flex-wrap gap-1.5">
        <span v-for="feature in fullFeatures" :key="feature.id" class="app-pill app-pill-neutral">
          <UIcon :name="feature.icon" class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          {{ feature.label }}
        </span>
      </div>
    </section>

    <section class="touch-section space-y-3">
      <div>
        <h2 class="app-section-title">建议使用大屏设备或桌面端</h2>
        <p class="app-caption mt-1">以下功能表单复杂或需要批量操作，手机小屏仍可打开，但更建议在桌面端完成。</p>
      </div>
      <div class="space-y-2">
        <NuxtLink
          v-for="feature in desktopOnlyFeatures"
          :key="feature.id"
          :to="desktopLink(feature.desktopPath || '/')"
          class="flex min-h-[4rem] items-center gap-3 rounded-xl border border-[color:var(--border-soft)] bg-[var(--surface-raised)] p-3 text-left transition-colors active:bg-gray-50 dark:active:bg-gray-900/60"
          :title="feature.description"
        >
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            <UIcon :name="feature.icon" class="h-5 w-5" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-medium text-gray-800 dark:text-gray-100">{{ feature.label }}</span>
            <span class="app-caption mt-0.5 block">{{ feature.description }}</span>
          </span>
          <UIcon name="i-lucide-chevron-right" class="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />
        </NuxtLink>
      </div>
      <UButton label="打开桌面版入口" icon="i-lucide-monitor" color="primary" variant="soft" size="md" class="w-full justify-start" @click="switchToDesktop" />
    </section>

    <section class="touch-section space-y-2">
      <h2 class="app-section-title">关于</h2>
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
        <span>SubX 触控端 · v{{ appVersion }}</span>
        <span>本地部署 · 字幕与密钥保留在本机</span>
      </div>
      <UButton label="切换回桌面版" icon="i-lucide-monitor" color="neutral" variant="ghost" size="md" class="w-full justify-start" @click="switchToDesktop" />
      <UButton v-if="clientMode" label="恢复自动识别界面" icon="i-lucide-rotate-ccw" color="neutral" variant="ghost" size="md" class="w-full justify-start" @click="resetClientMode" />
      <UButton v-if="authenticated" label="退出登录" icon="i-lucide-log-out" color="error" variant="ghost" size="md" class="w-full justify-start" @click="handleLogout" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import TouchPageHeader from '../../components/touch/TouchPageHeader.vue'
import TouchToggle from '../../components/touch/TouchToggle.vue'
import TouchSegmented from '../../components/touch/TouchSegmented.vue'
import { normalizeHexColor, useUiPreferences } from '../../composables/useUiPreferences'
import { useClientMode } from '../../composables/useClientMode'
import { TOUCH_DESKTOP_ONLY_FEATURES, TOUCH_FULL_FEATURES } from '~~/shared/touchCapabilities'

useHead({ title: '触控端设置 - SubX 触控端' })

const colorMode = useColorMode()
const toast = useToast()
const runtimeConfig = useRuntimeConfig()
const appVersion = runtimeConfig.public.appVersion
const { confirm } = useConfirm()
const { mode: clientMode, switchToDesktop, resetAuto } = useClientMode()
const { authenticated, logout } = useAuth()
const {
  preferences,
  fontSizes,
  densities,
  themePresets,
  effectiveColor,
  effectiveFontPx,
  customFontMin,
  customFontMax,
  setFontSize,
  setCustomFontSize,
  setDensity,
  setThemePreset,
  setCustomColor
} = useUiPreferences()

const fullFeatures = TOUCH_FULL_FEATURES
const desktopOnlyFeatures = TOUCH_DESKTOP_ONLY_FEATURES

const isDark = computed({
  get: () => colorMode.value === 'dark',
  set: (value: boolean) => { colorMode.preference = value ? 'dark' : 'light' }
})

const fontSizeItems = computed(() => fontSizes.map(item => ({ label: item.label, value: item.value })))
const densityItems = computed(() => densities.map(item => ({ label: item.label, value: item.value })))
const currentDensityDescription = computed(() => densities.find(item => item.value === preferences.density)?.description || '')
const customColorValue = computed(() => normalizeHexColor(preferences.customColor) ?? normalizeHexColor(effectiveColor.value) ?? '#14b8a6')

function onFontPreset(value: string) {
  if (value === 'compact' || value === 'standard' || value === 'comfortable') setFontSize(value)
}

function onDensityChange(value: string) {
  if (value === 'comfortable' || value === 'compact') setDensity(value)
}

function onCustomColor(value: string) {
  setCustomColor(value)
}

function desktopLink(path: string) {
  const [pathname, search = ''] = String(path || '/').split('?')
  const query: Record<string, string> = { desktop: '1' }
  for (const [key, value] of new URLSearchParams(search).entries()) {
    if (key !== 'desktop') query[key] = value
  }
  return { path: pathname || '/', query }
}

function resetClientMode() {
  resetAuto()
  toast.add({ title: '已恢复自动识别', description: '下次访问时将根据设备自动选择桌面端或触控端', color: 'success' })
}

async function handleLogout() {
  const confirmed = await confirm({
    title: '退出当前登录？',
    description: '退出后需要重新输入访问口令才能继续使用触控端。',
    confirmLabel: '退出登录',
    cancelLabel: '取消',
    color: 'warning'
  })
  if (!confirmed) return
  await logout()
}
</script>
