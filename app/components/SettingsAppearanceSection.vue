<template>
  <SettingsSection title="外观" description="仅保存在本机浏览器，即时生效。">
    <div class="space-y-5">
      <UFormField label="字体大小">
        <div class="flex items-center gap-3">
          <span class="text-[12px] tabular-nums text-gray-500 dark:text-gray-400">14</span>
          <div class="min-w-0 flex-1">
            <input
              type="range"
              :min="customFontMin"
              :max="customFontMax"
              step="1"
              :value="effectiveFontPx"
              class="w-full cursor-pointer accent-primary-600"
              aria-label="自定义字体大小"
              @input="setCustomFontSize(($event.target as HTMLInputElement).value)"
            >
            <div class="relative mt-1 h-4 text-[12px] text-gray-500 dark:text-gray-400">
              <button
                v-for="option in fontSizes"
                :key="option.value"
                type="button"
                class="absolute -translate-x-1/2 whitespace-nowrap transition-colors hover:text-primary-700 dark:hover:text-primary-300"
                :class="preferences.fontSize === option.value ? 'font-semibold text-primary-700 dark:text-primary-300' : ''"
                :style="{ left: `${((option.rootPx - customFontMin) / (customFontMax - customFontMin)) * 100}%` }"
                :aria-pressed="preferences.fontSize === option.value"
                @click="setFontSize(option.value)"
              >
                {{ option.label }}
              </button>
            </div>
          </div>
          <span class="w-10 shrink-0 text-right text-xs tabular-nums text-gray-600 dark:text-gray-300">{{ effectiveFontPx }}px</span>
        </div>
      </UFormField>

      <UFormField label="主题色">
        <div class="flex flex-wrap gap-2" role="group" aria-label="主题色预设">
          <button
            v-for="preset in themePresets"
            :key="preset.value"
            type="button"
            class="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
            :class="preferences.themePreset === preset.value
              ? 'border-primary-500 bg-primary-50 text-primary-800 dark:border-primary-400 dark:bg-primary-950/50 dark:text-primary-200'
              : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:border-gray-600'"
            :aria-pressed="preferences.themePreset === preset.value"
            :aria-label="`主题色：${preset.label}`"
            @click="setThemePreset(preset.value)"
          >
            <span class="h-3.5 w-3.5 rounded-full ring-1 ring-black/10 dark:ring-white/20" :style="{ backgroundColor: preset.color }" />
            {{ preset.label }}
          </button>
          <button
            type="button"
            class="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
            :class="preferences.themePreset === 'custom'
              ? 'border-primary-500 bg-primary-50 text-primary-800 dark:border-primary-400 dark:bg-primary-950/50 dark:text-primary-200'
              : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:border-gray-600'"
            :aria-pressed="preferences.themePreset === 'custom'"
            aria-label="主题色：自定义"
            @click="selectCustom"
          >
            <span class="h-3.5 w-3.5 rounded-full ring-1 ring-black/10 dark:ring-white/20" :style="{ backgroundColor: customColorValue }" />
            自定义
          </button>
        </div>

        <div class="mt-3 flex flex-wrap items-center gap-2">
          <input
            :value="colorPickerValue"
            type="color"
            class="h-9 w-12 cursor-pointer rounded-lg border border-gray-200 bg-white p-1 dark:border-gray-700 dark:bg-gray-900"
            aria-label="自定义主题色"
            @input="onColorPickerInput(($event.target as HTMLInputElement).value)"
          >
          <UInput
            :model-value="customColorDraft"
            placeholder="#14b8a6"
            class="w-40"
            aria-label="自定义主题色十六进制"
            @update:model-value="onHexInput(String($event))"
            @blur="onHexBlur"
          />
        </div>
      </UFormField>

      <UFormField label="界面密度">
        <div class="flex flex-wrap gap-2" role="group" aria-label="界面密度">
          <button
            v-for="option in densities"
            :key="option.value"
            type="button"
            class="rounded-lg border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
            :class="preferences.density === option.value
              ? 'border-primary-500 bg-primary-50 text-primary-800 dark:border-primary-400 dark:bg-primary-950/50 dark:text-primary-200'
              : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:border-gray-600'"
            :aria-pressed="preferences.density === option.value"
            :title="option.description"
            @click="setDensity(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
        <p class="mt-1.5 text-[12px] leading-5 text-gray-500 dark:text-gray-400">
          {{ densities.find(option => option.value === preferences.density)?.description }}
        </p>
      </UFormField>

      <div class="app-card-muted p-4">
        <div class="flex items-center justify-between gap-3">
          <p class="text-xs font-semibold text-gray-700 dark:text-gray-300">预览</p>
          <span class="app-pill app-pill-primary">主题色</span>
        </div>
        <p class="app-section-title mt-2">字幕翻译预览</p>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <span class="rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white">主按钮</span>
          <span class="rounded-lg bg-primary-50 px-3 py-1.5 text-xs font-medium text-primary-700 dark:bg-primary-950/50 dark:text-primary-200">标签</span>
          <span class="rounded-lg border border-primary-300 px-3 py-1.5 text-xs font-medium text-primary-700 dark:border-primary-700 dark:text-primary-200">描边</span>
        </div>
      </div>
    </div>
  </SettingsSection>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { normalizeHexColor, useUiPreferences } from '../composables/useUiPreferences'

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
  setThemePreset,
  setCustomColor,
  setDensity
} = useUiPreferences()

const customColorValue = computed(() => normalizeHexColor(preferences.customColor) ?? effectiveColor.value)
const customColorDraft = ref(customColorValue.value)
const colorPickerValue = computed(() => normalizeHexColor(customColorDraft.value) ?? normalizeHexColor(customColorValue.value) ?? effectiveColor.value)

watch(customColorValue, (value) => {
  if (normalizeHexColor(customColorDraft.value) !== value) customColorDraft.value = value
})

function onHexInput(value: string) {
  customColorDraft.value = value
  const normalized = normalizeHexColor(value)
  if (normalized) setCustomColor(normalized)
}

function onHexBlur() {
  const normalized = normalizeHexColor(customColorDraft.value)
  if (!normalized) {
    customColorDraft.value = customColorValue.value
    return
  }
  setCustomColor(normalized)
  customColorDraft.value = normalized
}

function onColorPickerInput(value: string) {
  const normalized = normalizeHexColor(value)
  if (!normalized) return
  setCustomColor(normalized)
  customColorDraft.value = normalized
}

function selectCustom() {
  setThemePreset('custom')
}
</script>
