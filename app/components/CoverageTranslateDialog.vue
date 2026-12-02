<template>
  <UModal
    :open="open"
    :title="`翻译 ${files.length} 个缺失文件`"
    description="设置批量默认，并按需为单个文件指定字幕轨或音轨；逐文件覆盖只影响该文件。"
    :ui="{ content: 'sm:max-w-5xl' }"
    @update:open="value => emit('update:open', value)"
  >
    <template #body>
      <div class="max-h-[72vh] space-y-4 overflow-y-auto overflow-x-hidden pr-1">
        <p v-if="validationError" class="app-info-banner app-info-error">
          {{ validationError }}
        </p>
        <p v-if="groupWarning" class="app-info-banner app-info-warning">
          {{ groupWarning }}
        </p>
        <section class="app-card space-y-3 p-3 sm:p-4">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="app-section-title">翻译默认</p>
              <p class="app-caption mt-0.5">未单独覆盖的文件都会使用这里的设置。</p>
            </div>
            <span class="app-pill app-pill-neutral">{{ files.length }} 个文件</span>
          </div>

          <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <UFormField label="翻译模型" class="sm:col-span-2 xl:col-span-1">
              <UInput v-model="form.model" class="w-full" :disabled="styleControlsDisabled" placeholder="留空使用服务端默认模型" />
            </UFormField>
            <UFormField label="目标语言">
              <USelect v-model="form.targetLanguage" :items="LANGUAGE_OPTIONS" class="w-full" :disabled="styleControlsDisabled" />
            </UFormField>
            <UFormField label="输出模式">
              <USelect v-model="form.outputMode" :items="outputModeItems" class="w-full" />
            </UFormField>
            <UFormField label="字幕格式">
              <USelect v-model="form.subtitleFormat" :items="subtitleFormatItems" class="w-full" />
            </UFormField>
            <UFormField label="双语布局">
              <USelect v-model="form.bilingualLayout" :items="bilingualLayoutItems" class="w-full" :disabled="form.outputMode !== 'bilingual'" />
            </UFormField>
            <UFormField label="翻译风格" class="sm:col-span-2 xl:col-span-1">
              <USelect v-model="form.stylePreset" :items="stylePresetItems" class="w-full" :disabled="styleControlsDisabled" />
            </UFormField>
          </div>

          <p v-if="styleControlsDisabled" class="app-info-banner app-info-warning">
            已选择仅导出原字幕：将跳过 AI 翻译，目标语言、翻译风格和字幕样式不会影响翻译结果。
          </p>

          <div :class="{ 'pointer-events-none opacity-60': styleControlsDisabled }" :aria-disabled="styleControlsDisabled" :inert="styleControlsDisabled ? true : undefined">
            <SubtitleStyleEditor
              :model-value="form.subtitleStyle"
              :output-mode="form.outputMode"
              :subtitle-format="form.subtitleFormat"
              :bilingual-layout="form.bilingualLayout"
              compact
              batch
              :show-preview="false"
              @update:model-value="updateSubtitleStyle"
            />
          </div>
        </section>

        <section class="app-card space-y-3 p-3 sm:p-4">
          <div class="min-w-0">
            <p class="app-section-title">轨道策略</p>
            <p class="app-caption mt-0.5">用于没有逐文件覆盖的文件；精确指定轨道时会优先使用逐文件选择。</p>
          </div>

          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="字幕语言优先">
              <USelect v-model="form.subtitleLanguage" :items="trackLanguageOptions" class="w-full" />
            </UFormField>
            <UFormField label="音轨语言优先">
              <USelect v-model="form.audioLanguage" :items="trackLanguageOptions" class="w-full" />
            </UFormField>
          </div>

          <div class="grid gap-2 sm:grid-cols-3">
            <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
              <span>优先默认轨</span>
              <USwitch v-model="form.preferDefault" aria-label="优先默认轨" />
            </label>
            <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
              <span>允许强制字幕轨</span>
              <USwitch v-model="form.allowForcedSubtitle" aria-label="允许强制字幕轨" />
            </label>
            <label class="app-field-row gap-2 text-xs text-gray-600 dark:text-gray-300">
              <span>无字幕时回退 ASR</span>
              <USwitch v-model="form.fallbackToAsr" aria-label="无字幕时回退 ASR" />
            </label>
          </div>
          <p v-if="config?.asrEnabled === false" class="text-xs leading-5 app-text-warning">
            当前未启用语音识别；选择“使用语音识别”的文件可能在任务执行时失败。
          </p>
        </section>

        <section class="app-card space-y-3 p-3 sm:p-4">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="app-section-title">逐文件覆盖</p>
              <p class="app-caption mt-0.5">默认跟随批量默认；展开文件时才会读取轨道，不会预先探测全部文件。</p>
            </div>
            <span class="app-pill" :class="overrideCount ? 'app-pill-primary' : 'app-pill-neutral'">已覆盖 {{ overrideCount }}</span>
          </div>

          <div v-if="!groups.length" class="app-empty space-y-2 py-6">
            <UIcon name="i-lucide-file-question" class="mx-auto h-6 w-6 text-gray-300 dark:text-gray-600" />
            <p class="app-caption">没有待翻译的缺失文件</p>
          </div>

          <div v-else class="space-y-3">
            <div v-for="group in groups" :key="group.key" class="space-y-1.5">
              <div class="flex min-w-0 flex-wrap items-center gap-2 px-0.5">
                <p class="min-w-0 break-all text-xs font-semibold text-gray-700 dark:text-gray-200">{{ group.label }}</p>
                <span class="app-meta">{{ group.files.length }} 个文件</span>
              </div>

              <div class="app-card divide-y divide-gray-100 overflow-hidden dark:divide-gray-800">
                <div v-for="file in group.files" :key="fileKey(file)">
                  <button
                    type="button"
                    class="flex w-full min-w-0 items-start gap-2 px-3 py-2.5 text-left transition-colors hover:bg-gray-50/80 dark:hover:bg-gray-900/40"
                    :aria-expanded="expandedKey === fileKey(file)"
                    @click="toggleFile(file)"
                  >
                    <UIcon
                      :name="expandedKey === fileKey(file) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                      class="mt-0.5 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500"
                    />
                    <div class="min-w-0 flex-1 space-y-0.5">
                      <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                        <p class="min-w-0 break-all text-sm font-medium text-gray-800 dark:text-gray-100">{{ file.name || file.path }}</p>
                        <span v-if="overrideLabel(file)" class="app-pill app-pill-primary">{{ overrideLabel(file) }}</span>
                        <span v-else class="app-pill app-pill-neutral">跟随批量默认</span>
                      </div>
                      <p class="app-meta break-all font-mono">{{ file.path }}</p>
                    </div>
                    <UIcon name="i-lucide-sliders-horizontal" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                  </button>

                  <div v-if="expandedKey === fileKey(file)" class="border-t border-gray-100 bg-gray-50/60 px-3 py-3 dark:border-gray-800 dark:bg-gray-900/30">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <p class="text-xs font-semibold text-gray-700 dark:text-gray-200">轨道来源</p>
                      <div class="flex flex-wrap gap-1.5">
                        <UButton label="应用到同组" icon="i-lucide-copy-check" size="xs" color="primary" variant="soft" @click="applyOverrideToGroup(file)" />
                        <UButton label="清除此文件覆盖" icon="i-lucide-eraser" size="xs" color="neutral" variant="ghost" :disabled="overrideMode(file) === 'default'" @click="clearFileOverride(file)" />
                      </div>
                    </div>

                    <URadioGroup
                      :model-value="overrideMode(file)"
                      :items="modeItems"
                      class="mt-2"
                      @update:model-value="value => onOverrideModeChange(file, value)"
                    />

                    <div v-if="trackLoading[fileKey(file)]" class="mt-3 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                      <UIcon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" />
                      正在读取轨道...
                    </div>
                    <div v-else-if="trackErrors[fileKey(file)]" class="app-info-banner app-info-error mt-3 flex-col items-stretch gap-1">
                      <span>{{ trackErrors[fileKey(file)] }}</span>
                      <span class="block opacity-80">仍可跟随批量默认提交，或重试展开以重新读取。</span>
                    </div>
                    <template v-else-if="overrideMode(file) === 'track'">
                      <p v-if="!currentTracks(file).length" class="app-info-banner app-info-warning mt-3">
                        未发现字幕轨道，可改用语音识别，或跟随批量默认。
                      </p>
                      <div v-else class="mt-2 space-y-1.5">
                        <button
                          v-for="track in currentTracks(file)"
                          :key="`subtitle-${fileKey(file)}-${track.index}`"
                          type="button"
                          class="flex w-full min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                          :disabled="trackDisabled(track)"
                          :class="isSelectedTrack(file, track.index, 'track')
                            ? 'border-primary-300 bg-primary-50/80 text-primary-900 dark:border-primary-800 dark:bg-primary-950/30 dark:text-primary-100'
                            : 'border-gray-200/80 bg-white/70 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-950/40 dark:hover:bg-gray-900/60'"
                          @click="selectSubtitleTrack(file, track)"
                        >
                          <UIcon
                            :name="isSelectedTrack(file, track.index, 'track') ? 'i-lucide-circle-check' : 'i-lucide-circle'"
                            class="mt-0.5 h-4 w-4 shrink-0"
                            :class="isSelectedTrack(file, track.index, 'track') ? 'text-primary-600 dark:text-primary-400' : 'text-gray-300 dark:text-gray-600'"
                          />
                          <div class="min-w-0 flex-1 space-y-0.5">
                            <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                              <span class="font-mono font-semibold">#{{ track.index }}</span>
                              <span>{{ track.language || 'und' }}</span>
                              <span v-if="track.isDefault" class="app-pill app-pill-info">默认</span>
                              <span v-if="track.isForced" class="app-pill app-pill-warning">强制</span>
                              <span class="app-pill app-pill-neutral">{{ track.isSupported ? '文本' : (ocrEnabled && !originalMode ? 'OCR' : 'OCR 未启用') }}</span>
                            </div>
                            <p v-if="track.title" class="min-w-0 break-all text-[11px] text-gray-500 dark:text-gray-400">{{ track.title }}</p>
                            <p class="min-w-0 break-all font-mono text-[11px] text-gray-500 dark:text-gray-400">{{ track.codec || 'unknown' }}</p>
                          </div>
                        </button>
                      </div>
                    </template>
                    <template v-else-if="overrideMode(file) === 'asr'">
                      <p v-if="!asrEnabled || originalMode" class="app-info-banner app-info-warning mt-3">
                        {{ originalMode ? '仅导出原字幕模式不能使用语音识别。' : '当前未启用语音识别，无法使用该覆盖。' }}
                      </p>
                      <p v-else-if="!currentAudioTracks(file).length" class="app-info-banner app-info-warning mt-3">
                        未发现音频轨道，无法使用语音识别；可改用指定字幕轨或跟随批量默认。
                      </p>
                      <div v-else class="mt-2 space-y-1.5">
                        <button
                          v-for="track in currentAudioTracks(file)"
                          :key="`audio-${fileKey(file)}-${track.index}`"
                          type="button"
                          class="flex w-full min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                          :disabled="!asrEnabled || originalMode"
                          :class="isSelectedTrack(file, track.index, 'asr')
                            ? 'border-primary-300 bg-primary-50/80 text-primary-900 dark:border-primary-800 dark:bg-primary-950/30 dark:text-primary-100'
                            : 'border-gray-200/80 bg-white/70 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-950/40 dark:hover:bg-gray-900/60'"
                          @click="selectAudioTrack(file, track)"
                        >
                          <UIcon
                            :name="isSelectedTrack(file, track.index, 'asr') ? 'i-lucide-circle-check' : 'i-lucide-circle'"
                            class="mt-0.5 h-4 w-4 shrink-0"
                            :class="isSelectedTrack(file, track.index, 'asr') ? 'text-primary-600 dark:text-primary-400' : 'text-gray-300 dark:text-gray-600'"
                          />
                          <div class="min-w-0 flex-1 space-y-0.5">
                            <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                              <span class="font-mono font-semibold">#{{ track.index }}</span>
                              <span>{{ track.language || 'und' }}</span>
                              <span v-if="track.isDefault" class="app-pill app-pill-info">默认</span>
                              <span v-if="track.isForced" class="app-pill app-pill-warning">强制</span>
                              <span v-if="track.channels" class="app-pill app-pill-neutral">{{ track.channels }}ch</span>
                            </div>
                            <p v-if="track.title" class="min-w-0 break-all text-[11px] text-gray-500 dark:text-gray-400">{{ track.title }}</p>
                            <p class="min-w-0 break-all font-mono text-[11px] text-gray-500 dark:text-gray-400">{{ track.codec || 'unknown' }}</p>
                          </div>
                        </button>
                      </div>
                    </template>
                    <p v-else class="mt-3 text-xs leading-5 text-gray-500 dark:text-gray-400">
                      此文件会使用上方批量默认和轨道策略。
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </template>

    <template #footer>
      <div class="sticky bottom-0 z-10 flex w-full flex-col gap-2 border-t border-gray-200/85 bg-white/95 pt-3 backdrop-blur dark:border-gray-800/80 dark:bg-gray-900/90 sm:flex-row sm:items-center sm:justify-between">
        <p class="min-w-0 text-xs text-gray-600 dark:text-gray-300">
          将创建 <span class="font-semibold tabular-nums">{{ files.length }}</span> 个文件
          <span v-if="overrideCount" class="text-primary-600 dark:text-primary-400"> · 已单独覆盖 {{ overrideCount }} 个</span>
        </p>
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton label="取消" color="neutral" variant="ghost" :disabled="submitting" @click="emit('update:open', false)" />
          <UButton
            :label="submitting ? '正在创建...' : `创建 ${files.length} 个翻译任务`"
            icon="i-lucide-languages"
            color="primary"
            :loading="submitting"
            :disabled="!files.length || submitting"
            @click="submit"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { TrackInfo, TrackPolicy, SubtitleOutputStyle } from '~~/types'
import { LANGUAGE_OPTIONS } from '~~/shared/languages'
import { STYLE_PRESETS } from '~~/shared/stylePresets'
import { createSubtitleStyle, normalizeSubtitleStyle } from '~~/shared/subtitleStyles'
import {
  buildCoverageTranslatePayload,
  coverageTranslateDirectory,
  coverageTranslateFileKey,
  coverageTranslateGroupKey,
  type CoverageTranslateFile,
  type CoverageTranslateOverride,
  type CoverageTranslatePayload
} from '~~/shared/coverageTranslate'

type OverrideMode = 'default' | 'track' | 'asr'
type SubtitleFormat = 'srt' | 'ass' | 'vtt' | 'ttml' | 'both'
type OutputMode = 'translated' | 'bilingual' | 'original'
type BilingualLayout = 'translated_first' | 'original_first'

interface FileOverride extends CoverageTranslateOverride {
  mode: OverrideMode
}

interface TrackCache {
  tracks: TrackInfo[]
  audioTracks: TrackInfo[]
}

const props = withDefaults(defineProps<{
  open: boolean
  files: CoverageTranslateFile[]
  config?: Record<string, any>
  targetLanguage?: string
  submitting?: boolean
}>(), {
  config: () => ({}),
  targetLanguage: '',
  submitting: false
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'submit': [payload: CoverageTranslatePayload]
}>()

const outputModeItems = [
  { label: '仅显示译文', value: 'translated' },
  { label: '双语对照', value: 'bilingual' },
  { label: '仅导出原字幕', value: 'original' }
]
const subtitleFormatItems = [
  { label: 'SRT', value: 'srt' },
  { label: 'ASS', value: 'ass' },
  { label: 'VTT', value: 'vtt' },
  { label: 'TTML', value: 'ttml' },
  { label: 'SRT + ASS', value: 'both' }
]
const bilingualLayoutItems = [
  { label: '译文在上', value: 'translated_first' },
  { label: '原文在上', value: 'original_first' }
]
const trackLanguageOptions = [
  { label: '自动', value: 'auto' },
  ...LANGUAGE_OPTIONS
]
const asrEnabled = computed(() => props.config?.asrEnabled !== false)
const ocrEnabled = computed(() => props.config?.ocrEnabled !== false)
const originalMode = computed(() => form.outputMode === 'original' || form.targetLanguage === 'original')
const modeItems = computed(() => [
  { label: '跟随批量默认', value: 'default' },
  { label: '指定字幕轨', value: 'track' },
  { label: '使用语音识别', value: 'asr', disabled: originalMode.value || !asrEnabled.value }
])
const validationError = ref('')
const groupWarning = ref('')

const form = reactive({
  model: '',
  targetLanguage: 'zh-CN',
  outputMode: 'translated' as OutputMode,
  subtitleFormat: 'srt' as SubtitleFormat,
  bilingualLayout: 'translated_first' as BilingualLayout,
  stylePreset: 'default',
  subtitleStyle: createSubtitleStyle('mono_clean', 'translated') as SubtitleOutputStyle,
  subtitleStylePreset: 'mono_clean',
  subtitleLanguage: 'auto',
  audioLanguage: 'auto',
  preferDefault: true,
  allowForcedSubtitle: false,
  fallbackToAsr: true
})

const overrides = ref<Record<string, FileOverride>>({})
const expandedKey = ref('')
const trackCache = ref<Record<string, TrackCache>>({})
const trackLoading = ref<Record<string, boolean>>({})
const trackErrors = ref<Record<string, string>>({})

const customStylePresets = computed(() => Array.isArray(props.config?.customStylePresets) ? props.config.customStylePresets : [])
const stylePresetItems = computed(() => [...STYLE_PRESETS, ...customStylePresets.value].map(preset => ({
  label: preset.name,
  value: preset.id
})))
const styleControlsDisabled = computed(() => form.outputMode === 'original' || form.targetLanguage === 'original')

const groups = computed(() => {
  const map = new Map<string, { key: string, label: string, files: CoverageTranslateFile[] }>()
  for (const file of props.files) {
    const key = coverageTranslateGroupKey(file)
    let group = map.get(key)
    if (!group) {
      const directory = coverageTranslateDirectory(file.path)
      group = {
        key,
        label: file.seriesTitle || file.seriesKey || directory || '根目录',
        files: []
      }
      map.set(key, group)
    }
    group.files.push(file)
  }
  return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'))
})

const overrideCount = computed(() => {
  return Object.values(overrides.value).filter(override => override.mode !== 'default' && override.sourceType).length
})

const payloadOverrides = computed<Record<string, CoverageTranslateOverride>>(() => {
  const result: Record<string, CoverageTranslateOverride> = {}
  for (const [key, override] of Object.entries(overrides.value)) {
    if (!override.sourceType || override.trackIndex == null) continue
    result[key] = {
      sourceType: override.sourceType,
      trackIndex: override.trackIndex
    }
  }
  return result
})

const trackPolicy = computed<TrackPolicy>(() => ({
  ...(form.subtitleLanguage !== 'auto' ? { subtitleLanguage: form.subtitleLanguage } : {}),
  ...(form.audioLanguage !== 'auto' ? { audioLanguage: form.audioLanguage } : {}),
  preferDefault: form.preferDefault,
  allowForcedSubtitle: form.allowForcedSubtitle,
  fallbackToAsr: form.fallbackToAsr
}))

watch(() => props.open, (open) => {
  if (open) initialize()
}, { immediate: true })

watch(() => form.outputMode, () => {
  validationError.value = ''
  const normalized = normalizeSubtitleStyle(form.subtitleStyle, form.outputMode)
  form.subtitleStyle = normalized
  form.subtitleStylePreset = normalized.presetId
  pruneDisabledOverrides()
})

watch(() => form.targetLanguage, () => {
  validationError.value = ''
})

function initialize() {
  const config = props.config || {}
  const outputMode = normalizeOutputMode(config.outputMode)
  const subtitleStyle = normalizeSubtitleStyle(
    config.subtitleStyle || config.subtitleStylePreset || 'mono_clean',
    outputMode
  )
  form.model = String(config.defaultModel || '')
  form.targetLanguage = String(props.targetLanguage || config.targetLanguage || 'zh-CN')
  form.outputMode = outputMode
  form.subtitleFormat = normalizeSubtitleFormat(config.subtitleFormat)
  form.bilingualLayout = config.bilingualLayout === 'original_first' ? 'original_first' : 'translated_first'
  form.stylePreset = String(config.stylePreset || 'default')
  form.subtitleStyle = subtitleStyle
  form.subtitleStylePreset = subtitleStyle.presetId
  form.subtitleLanguage = 'auto'
  form.audioLanguage = 'auto'
  form.preferDefault = true
  form.allowForcedSubtitle = false
  form.fallbackToAsr = true
  overrides.value = {}
  expandedKey.value = ''
  trackCache.value = {}
  trackLoading.value = {}
  trackErrors.value = {}
  validationError.value = ''
  groupWarning.value = ''
  pruneDisabledOverrides()
}

function pruneDisabledOverrides() {
  const shouldDropAsr = originalMode.value || !asrEnabled.value
  const shouldDropOcr = originalMode.value || !ocrEnabled.value
  const next: Record<string, FileOverride> = {}
  for (const [key, override] of Object.entries(overrides.value)) {
    if (override.mode !== 'default') {
      if (override.sourceType === 'asr' && shouldDropAsr) continue
      if (override.sourceType === 'ocr' && shouldDropOcr) continue
    }
    next[key] = override
  }
  overrides.value = next
}

function normalizeOutputMode(value: unknown): OutputMode {
  return value === 'bilingual' || value === 'original' ? value : 'translated'
}

function normalizeSubtitleFormat(value: unknown): SubtitleFormat {
  return value === 'ass' || value === 'vtt' || value === 'ttml' || value === 'both' ? value : 'srt'
}

function fileKey(file: CoverageTranslateFile) {
  return coverageTranslateFileKey(file)
}

function overrideMode(file: CoverageTranslateFile): OverrideMode {
  return overrides.value[fileKey(file)]?.mode || 'default'
}

function overrideLabel(file: CoverageTranslateFile) {
  const override = overrides.value[fileKey(file)]
  if (!override || override.mode === 'default') return ''
  if (override.mode === 'asr') {
    return override.trackIndex != null ? `语音识别 #${override.trackIndex}` : '语音识别（待选音轨）'
  }
  if (override.trackIndex == null) return '指定字幕轨（待选轨道）'
  return `${override.sourceType === 'ocr' ? 'OCR' : '内嵌'} #${override.trackIndex}`
}

function currentTracks(file: CoverageTranslateFile) {
  return trackCache.value[fileKey(file)]?.tracks || []
}

function currentAudioTracks(file: CoverageTranslateFile) {
  return trackCache.value[fileKey(file)]?.audioTracks || []
}

function isSelectedTrack(file: CoverageTranslateFile, trackIndex: number, mode: OverrideMode) {
  const override = overrides.value[fileKey(file)]
  return Boolean(override && override.mode === mode && override.trackIndex === trackIndex)
}

async function toggleFile(file: CoverageTranslateFile) {
  const key = fileKey(file)
  if (expandedKey.value === key) {
    expandedKey.value = ''
    return
  }
  expandedKey.value = key
  await ensureTracks(file)
}

async function ensureTracks(file: CoverageTranslateFile) {
  const key = fileKey(file)
  if (trackCache.value[key] || trackLoading.value[key]) return
  trackLoading.value = { ...trackLoading.value, [key]: true }
  const nextErrors = { ...trackErrors.value }
  delete nextErrors[key]
  trackErrors.value = nextErrors
  try {
    const result = await $fetch<{ tracks?: TrackInfo[], audioTracks?: TrackInfo[] }>('/api/tracks', {
      query: {
        path: file.path,
        rootId: file.rootId
      }
    })
    trackCache.value = {
      ...trackCache.value,
      [key]: {
        tracks: Array.isArray(result?.tracks) ? result.tracks : [],
        audioTracks: Array.isArray(result?.audioTracks) ? result.audioTracks : []
      }
    }
    autoSelectFirstTrack(file)
  } catch (error: any) {
    trackErrors.value = {
      ...trackErrors.value,
      [key]: error?.data?.message || error?.message || '读取轨道失败'
    }
  } finally {
    const nextLoading = { ...trackLoading.value }
    delete nextLoading[key]
    trackLoading.value = nextLoading
  }
}

function pickSubtitleTrack(tracks: TrackInfo[]) {
  return tracks.find(track => track.isSupported && !track.isForced && !trackDisabled(track))
    || tracks.find(track => track.isSupported && !trackDisabled(track))
    || tracks.find(track => !trackDisabled(track))
    || tracks[0]
}

function autoSelectFirstTrack(file: CoverageTranslateFile) {
  const key = fileKey(file)
  const override = overrides.value[key]
  const cache = trackCache.value[key]
  if (!override || override.mode === 'default' || !cache) return
  const tracks = override.mode === 'asr' ? cache.audioTracks : cache.tracks
  const currentValid = override.trackIndex != null
    && tracks.some(track => track.index === override.trackIndex && !trackDisabled(track))
  if (currentValid) return
  const first = override.mode === 'asr'
    ? (cache.audioTracks.find(track => track.isDefault) || cache.audioTracks[0])
    : pickSubtitleTrack(cache.tracks)
  if (!first) return
  overrides.value = {
    ...overrides.value,
    [key]: override.mode === 'asr' ? audioTrackOverride(first) : subtitleTrackOverride(first)
  }
}

function trackDisabled(track: TrackInfo) {
  return !track.isSupported && (originalMode.value || !ocrEnabled.value)
}

function onOverrideModeChange(file: CoverageTranslateFile, value: unknown) {
  const mode = value === 'track' || value === 'asr' ? value : 'default'
  setOverrideMode(file, mode)
}

function setOverrideMode(file: CoverageTranslateFile, mode: OverrideMode) {
  const key = fileKey(file)
  if (mode === 'default') {
    clearFileOverride(file)
    return
  }
  if (mode === 'track') {
    const tracks = currentTracks(file)
    const first = tracks.find(track => track.isSupported && !track.isForced)
      || tracks.find(track => track.isSupported)
      || tracks[0]
    overrides.value = {
      ...overrides.value,
      [key]: first ? subtitleTrackOverride(first) : { mode: 'track' }
    }
    return
  }
  if (originalMode.value || !asrEnabled.value) {
    validationError.value = originalMode.value
      ? '仅导出原字幕模式不能使用语音识别覆盖。'
      : '当前未启用语音识别，不能使用语音识别覆盖。'
    return
  }
  const audioTracks = currentAudioTracks(file)
  const firstAudio = audioTracks.find(track => track.isDefault) || audioTracks[0]
  overrides.value = {
    ...overrides.value,
    [key]: firstAudio ? audioTrackOverride(firstAudio) : { mode: 'asr' }
  }
}

function subtitleTrackOverride(track: TrackInfo): FileOverride {
  return {
    mode: 'track',
    sourceType: track.isSupported ? 'embedded' : 'ocr',
    trackIndex: track.index
  }
}

function audioTrackOverride(track: TrackInfo): FileOverride {
  return {
    mode: 'asr',
    sourceType: 'asr',
    trackIndex: track.index
  }
}

function selectSubtitleTrack(file: CoverageTranslateFile, track: TrackInfo) {
  if (trackDisabled(track)) return
  validationError.value = ''
  overrides.value = {
    ...overrides.value,
    [fileKey(file)]: subtitleTrackOverride(track)
  }
}

function selectAudioTrack(file: CoverageTranslateFile, track: TrackInfo) {
  if (originalMode.value || !asrEnabled.value) return
  validationError.value = ''
  overrides.value = {
    ...overrides.value,
    [fileKey(file)]: audioTrackOverride(track)
  }
}

function clearFileOverride(file: CoverageTranslateFile) {
  const key = fileKey(file)
  if (!overrides.value[key]) return
  const next = { ...overrides.value }
  delete next[key]
  overrides.value = next
}

async function applyOverrideToGroup(file: CoverageTranslateFile) {
  const key = fileKey(file)
  const source = overrides.value[key]
  const groupKey = coverageTranslateGroupKey(file)
  groupWarning.value = ''
  validationError.value = ''
  const isDefault = !source || source.mode === 'default'
  if (!isDefault) await ensureTracks(file)
  const next = { ...overrides.value }
  let applied = 0
  let skipped = 0
  let sourceTrackMissing = false
  if (!isDefault) {
    const sourceCache = trackCache.value[key]
    const sourceTracks = source.mode === 'asr' ? sourceCache?.audioTracks : sourceCache?.tracks
    const sourceTrack = sourceTracks?.find(track => track.index === source.trackIndex)
    if (source?.trackIndex == null || !sourceTrack || trackDisabled(sourceTrack)) sourceTrackMissing = true
  }
  const members = props.files.filter(member => coverageTranslateGroupKey(member) === groupKey)
  for (const member of members) {
    const memberKey = fileKey(member)
    if (isDefault) {
      delete next[memberKey]
      continue
    }
    if (memberKey !== key) await ensureTracks(member)
    const memberCache = trackCache.value[memberKey]
    const memberTracks = source.mode === 'asr' ? memberCache?.audioTracks : memberCache?.tracks
    const match = sourceTrackMissing
      ? null
      : memberTracks?.find(track => track.index === source.trackIndex && !trackDisabled(track))
    if (match) {
      next[memberKey] = { ...source }
      applied += 1
    } else {
      if (next[memberKey] && next[memberKey]!.mode === source.mode) delete next[memberKey]
      skipped += 1
    }
  }
  overrides.value = next
  if (sourceTrackMissing) {
    validationError.value = '当前文件还没有可用的轨道选择，请先选择有效轨道再应用到同组。'
    return
  }
  if (skipped > 0) {
    groupWarning.value = `已应用到 ${applied} 个同结构文件；${skipped} 个文件缺少同一轨道或读取失败，已跳过。`
  }
}

function updateSubtitleStyle(value: SubtitleOutputStyle) {
  const normalized = normalizeSubtitleStyle(value, form.outputMode)
  form.subtitleStyle = normalized
  form.subtitleStylePreset = normalized.presetId
}

function submit() {
  if (!props.files.length || props.submitting) return
  validationError.value = ''
  if (originalMode.value) {
    const invalid = Object.values(overrides.value).find(override => (
      override.mode !== 'default' && (override.sourceType === 'asr' || override.sourceType === 'ocr')
    ))
    if (invalid) {
      validationError.value = '仅导出原字幕模式不能使用 ASR/OCR 轨道覆盖，请改用字幕轨或跟随批量默认。'
      return
    }
  }
  for (const [key, override] of Object.entries(overrides.value)) {
    if (override.mode === 'default') continue
    const file = props.files.find(item => fileKey(item) === key)
    const label = file?.name || file?.path || '所选文件'
    if (!override.sourceType || override.trackIndex == null) {
      validationError.value = `${label} 尚未选择有效轨道，请选择轨道或改为跟随批量默认。`
      return
    }
    const cache = trackCache.value[key]
    if (cache) {
      const tracks = override.mode === 'asr' ? cache.audioTracks : cache.tracks
      const selected = tracks.find(track => track.index === override.trackIndex)
      if (!selected || trackDisabled(selected)) {
        validationError.value = `${label} 的轨道已不可用，请重新选择轨道。`
        return
      }
    }
  }
  emit('submit', buildCoverageTranslatePayload(props.files, payloadOverrides.value, {
    model: form.model.trim(),
    targetLanguage: form.targetLanguage,
    outputMode: form.outputMode,
    subtitleFormat: form.subtitleFormat,
    bilingualLayout: form.bilingualLayout,
    stylePreset: form.stylePreset,
    subtitleStyle: normalizeSubtitleStyle(form.subtitleStyle, form.outputMode),
    trackPolicy: trackPolicy.value
  }))
}
</script>
