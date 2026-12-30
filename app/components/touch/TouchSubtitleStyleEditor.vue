<template>
  <div class="space-y-4">
    <div class="space-y-1.5">
      <label for="touch-style-preset" class="text-xs font-medium text-gray-600 dark:text-gray-300">样式预设</label>
      <select
        id="touch-style-preset"
        class="touch-field"
        :value="draft.presetId"
        @change="onPresetChange"
      >
        <option v-for="option in presetOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <p v-if="currentPreset?.description" class="app-caption">{{ currentPreset.description }}</p>
    </div>

    <div v-if="!supportsTypography" class="app-info-banner app-info-warning text-xs leading-5">
      当前格式不保存字体、颜色与描边。切换到 ASS 或 SRT + ASS 后，下面样式才会生效。
    </div>
    <div v-else-if="draft.presetId === 'inherit'" class="app-info-banner app-info-info text-xs leading-5">
      已选择“沿用原样式”，会保留源 ASS 的字体、颜色和定位，下方自定义字段不会覆盖源样式。
    </div>

    <TouchSegmented
      v-if="showBoth"
      v-model="activePart"
      :items="[{ label: '译文样式', value: 'translated' }, { label: '原文样式', value: 'original' }]"
      label="字幕样式对象"
    />

    <div class="space-y-3">
      <div class="space-y-1.5">
        <label class="text-xs font-medium text-gray-600 dark:text-gray-300" :for="`touch-font-${activePart}`">字体</label>
        <select
          :id="`touch-font-${activePart}`"
          class="touch-field"
          :value="currentTypo.fontFamily"
          :disabled="typographyDisabled"
          @change="updateTypo('fontFamily', ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="font in fontOptions" :key="font.value" :value="font.value">{{ font.label }}</option>
        </select>
        <p v-if="fontWarning(currentTypo.fontFamily)" class="app-caption text-[color:var(--ui-warning)]">{{ fontWarning(currentTypo.fontFamily) }}</p>
      </div>

      <TouchStepper
        :model-value="currentTypo.fontSize"
        label="字号"
        :min="12"
        :max="120"
        :step="1"
        suffix="px"
        :disabled="typographyDisabled"
        @update:model-value="updateTypo('fontSize', $event)"
      />
      <TouchStepper
        :model-value="currentTypo.marginV"
        label="垂直边距"
        :min="0"
        :max="300"
        :step="2"
        suffix="px"
        :disabled="typographyDisabled"
        @update:model-value="updateTypo('marginV', $event)"
      />
      <TouchColorField
        :model-value="currentTypo.primaryColor"
        label="文字颜色"
        :disabled="typographyDisabled"
        @update:model-value="updateTypo('primaryColor', $event)"
      />
      <TouchColorField
        :model-value="currentTypo.outlineColor"
        label="描边颜色"
        :disabled="typographyDisabled"
        @update:model-value="updateTypo('outlineColor', $event)"
      />
      <TouchStepper
        :model-value="currentTypo.outlineWidth"
        label="描边宽度"
        :min="0"
        :max="10"
        :step="0.5"
        suffix="px"
        :disabled="typographyDisabled"
        @update:model-value="updateTypo('outlineWidth', $event)"
      />
      <TouchStepper
        :model-value="currentTypo.shadow"
        label="文字阴影"
        :min="0"
        :max="10"
        :step="0.5"
        suffix="px"
        :disabled="typographyDisabled"
        @update:model-value="updateTypo('shadow', $event)"
      />

      <div>
        <p class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">对齐方式</p>
        <TouchSegmented
          :model-value="currentTypo.alignment"
          :items="alignmentItems"
          label="字幕对齐方式"
          @update:model-value="setAlignment"
        />
      </div>

      <div class="grid grid-cols-2 gap-2" role="group" aria-label="字形">
        <button
          type="button"
          :aria-pressed="currentTypo.bold"
          :disabled="typographyDisabled"
          class="min-h-12 rounded-xl border text-sm font-semibold transition-colors disabled:opacity-45"
          :class="currentTypo.bold
            ? 'border-primary-500 bg-primary-50 text-primary-800 dark:border-primary-400 dark:bg-primary-950/40 dark:text-primary-200'
            : 'border-[color:var(--border-soft)] bg-[var(--surface-raised)] text-gray-700 dark:text-gray-200'"
          @click="updateTypo('bold', !currentTypo.bold)"
        >
          加粗
        </button>
        <button
          type="button"
          :aria-pressed="currentTypo.italic"
          :disabled="typographyDisabled"
          class="min-h-12 rounded-xl border text-sm font-medium italic transition-colors disabled:opacity-45"
          :class="currentTypo.italic
            ? 'border-primary-500 bg-primary-50 text-primary-800 dark:border-primary-400 dark:bg-primary-950/40 dark:text-primary-200'
            : 'border-[color:var(--border-soft)] bg-[var(--surface-raised)] text-gray-700 dark:text-gray-200'"
          @click="updateTypo('italic', !currentTypo.italic)"
        >
          斜体
        </button>
      </div>
    </div>

    <div class="space-y-3 border-t border-gray-100 pt-4 dark:border-gray-800">
      <TouchStepper
        v-if="showBoth"
        :model-value="draft.lineGap"
        label="双语行距"
        :min="0"
        :max="120"
        :step="1"
        suffix="px"
        :disabled="typographyDisabled || outputMode !== 'bilingual'"
        @update:model-value="draft.lineGap = $event"
      />
      <TouchToggle
        v-model="draft.background.enabled"
        label="字幕背景框"
        description="在字幕文字后叠加半透明底色"
        :disabled="typographyDisabled"
      />
      <template v-if="draft.background.enabled">
        <TouchStepper
          v-model="draft.background.opacity"
          label="背景透明度"
          :min="0"
          :max="100"
          :step="5"
          suffix="%"
          :disabled="typographyDisabled"
        />
        <TouchColorField
          v-model="draft.background.color"
          label="背景颜色"
          :disabled="typographyDisabled"
        />
        <TouchStepper
          v-model="draft.background.padding"
          label="背景内边距"
          :min="0"
          :max="30"
          :step="1"
          suffix="px"
          :disabled="typographyDisabled"
        />
      </template>
    </div>

    <div class="space-y-2">
      <p class="text-xs font-medium text-gray-600 dark:text-gray-300">样式预览</p>
      <div
        class="flex min-h-40 justify-center overflow-hidden rounded-2xl bg-gradient-to-b from-gray-700 via-gray-900 to-black p-4"
        :class="previewAlignment === 'top' ? 'items-start' : 'items-end'"
      >
        <div class="flex w-full flex-col items-center text-center" :style="previewGapStyle">
          <template v-if="bilingualLayout === 'original_first'">
            <span
              v-if="outputMode !== 'translated'"
              :style="previewStyle(draft.original)"
              class="max-w-full break-words"
            >This is the original subtitle.</span>
            <span
              v-if="outputMode !== 'original'"
              :style="previewStyle(draft.translated)"
              class="max-w-full break-words"
            >这是译文示例字幕。</span>
          </template>
          <template v-else>
            <span
              v-if="outputMode !== 'original'"
              :style="previewStyle(draft.translated)"
              class="max-w-full break-words"
            >这是译文示例字幕。</span>
            <span
              v-if="outputMode !== 'translated'"
              :style="previewStyle(draft.original)"
              class="max-w-full break-words"
            >This is the original subtitle.</span>
          </template>
        </div>
      </div>
      <p class="app-caption">预览为样式示意，实际导出以 ASS 渲染为准；SRT 仅保留文本与换行。</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { SubtitleOutputStyle, SubtitleTypographyStyle } from '~~/types'
import {
  buildSubtitleFontOptions,
  createSubtitleStyle,
  getSubtitleStylePresetDefinition,
  getSubtitleStylePresetOptions,
  isFontInstalled,
  normalizeSubtitleStyle
} from '~~/shared/subtitleStyles'
import { useServerFonts } from '../../composables/useServerFonts'
import TouchSegmented from './TouchSegmented.vue'
import TouchStepper from './TouchStepper.vue'
import TouchToggle from './TouchToggle.vue'
import TouchColorField from './TouchColorField.vue'

const props = defineProps<{
  modelValue: SubtitleOutputStyle
  outputMode: 'translated' | 'bilingual' | 'original'
  subtitleFormat?: 'srt' | 'ass' | 'vtt' | 'ttml' | 'both'
  bilingualLayout?: 'translated_first' | 'original_first'
}>()

const emit = defineEmits<{ 'update:modelValue': [value: SubtitleOutputStyle] }>()

const { fonts: serverFonts, load: loadServerFonts } = useServerFonts()
const draft = ref(normalizeSubtitleStyle(props.modelValue, props.outputMode))
const activePart = ref<'original' | 'translated'>(props.outputMode === 'original' ? 'original' : 'translated')
let syncingFromProps = false

const supportsTypography = computed(() => ['ass', 'both'].includes(String(props.subtitleFormat || '')))
const showBoth = computed(() => props.outputMode === 'bilingual')
const typographyDisabled = computed(() => !supportsTypography.value || draft.value.presetId === 'inherit')
const presetOptions = computed(() => getSubtitleStylePresetOptions(props.outputMode))
const currentPreset = computed(() => getSubtitleStylePresetDefinition(draft.value.presetId))
const fontOptions = computed(() => buildSubtitleFontOptions(serverFonts.value))
const currentTypo = computed<SubtitleTypographyStyle>(() => draft.value[activePart.value])
const previewAlignment = computed(() => props.outputMode === 'original' ? draft.value.original.alignment : draft.value.translated.alignment)
const previewGapStyle = computed(() => props.outputMode === 'bilingual'
  ? { rowGap: `${Math.max(0, Number(draft.value.lineGap) || 0)}px` }
  : {})
const alignmentItems = [
  { label: '底部', value: 'bottom' },
  { label: '顶部', value: 'top' }
]

watch(() => props.outputMode, (mode) => {
  if (mode === 'original') activePart.value = 'original'
  else if (mode === 'translated') activePart.value = 'translated'
})

watch(() => props.modelValue, (value) => {
  const next = normalizeSubtitleStyle(value, props.outputMode)
  if (JSON.stringify(next) === JSON.stringify(draft.value)) return
  syncingFromProps = true
  draft.value = next
  void nextTick(() => { syncingFromProps = false })
}, { deep: true })

watch(draft, (value) => {
  if (syncingFromProps) return
  emit('update:modelValue', normalizeSubtitleStyle(JSON.parse(JSON.stringify(value)), props.outputMode))
}, { deep: true })

function onPresetChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  draft.value = createSubtitleStyle(value, props.outputMode)
}

function updateTypo<K extends keyof SubtitleTypographyStyle>(key: K, value: SubtitleTypographyStyle[K]) {
  if (typographyDisabled.value) return
  ;(draft.value[activePart.value] as SubtitleTypographyStyle)[key] = value
}

function setAlignment(value: string) {
  if (value === 'bottom' || value === 'top') updateTypo('alignment', value)
}

function fontWarning(family: string) {
  if (!serverFonts.value.length || !family || isFontInstalled(family, serverFonts.value)) return ''
  return `服务器未安装「${family}」，实景预览可能使用回退字体`
}

function previewStyle(typography: SubtitleTypographyStyle) {
  const width = Math.max(0, Number(typography.outlineWidth) || 0)
  const shadow = Math.max(0, Number(typography.shadow) || 0)
  const background = draft.value.background
  return {
    color: typography.primaryColor,
    fontFamily: typography.fontFamily,
    fontSize: `${Math.max(16, Math.round((Number(typography.fontSize) || 48) * 0.42))}px`,
    fontWeight: typography.bold ? '700' : '400',
    fontStyle: typography.italic ? 'italic' : 'normal',
    WebkitTextStroke: !background.enabled && width > 0 ? `${Math.max(0.5, width * 0.45)}px ${typography.outlineColor}` : undefined,
    paintOrder: 'stroke fill',
    textShadow: shadow > 0 ? `0 ${Math.max(1, Math.round(shadow * 1.4))}px ${Math.max(2, Math.round(shadow * 2.2))}px rgba(0,0,0,.85)` : undefined,
    background: background.enabled ? hexToRgba(background.color, background.opacity) : undefined,
    padding: background.enabled ? `${Math.max(2, Math.round(background.padding * 0.55))}px` : undefined,
    borderRadius: background.enabled ? '6px' : undefined,
    lineHeight: 1.25
  }
}

function hexToRgba(color: string, opacity: number) {
  const match = String(color || '').trim().match(/^#([0-9a-f]{6})$/i)
  if (!match) return color
  const hex = match[1]!
  const r = Number.parseInt(hex.slice(0, 2), 16)
  const g = Number.parseInt(hex.slice(2, 4), 16)
  const b = Number.parseInt(hex.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, Number(opacity) || 0) / 100)})`
}

onMounted(() => { void loadServerFonts() })
</script>
