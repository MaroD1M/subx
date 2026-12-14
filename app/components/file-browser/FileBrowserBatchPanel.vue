<template>
  <div class="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
    <div class="space-y-3 p-3">
      <div class="app-stat flex items-start gap-2.5">
        <UIcon name="i-lucide-list-plus" class="mt-0.5 h-5 w-5 shrink-0 text-primary-600 dark:text-primary-300" />
        <div class="min-w-0 flex-1">
          <h3 class="app-section-title">批量默认设置</h3>
          <p class="app-meta">已选 {{ selectedFileCount }} 个；未单独覆盖的文件继承此处设置。</p>
        </div>
        <UButton v-if="selectedFileCount" label="清空" icon="i-lucide-x" color="neutral" variant="ghost" size="xs" @click="emit('clear-selection')" />
      </div>

      <div class="app-card-muted p-3">
        <div class="mb-2 flex items-center justify-between gap-2">
          <p class="text-xs font-semibold text-gray-700 dark:text-gray-200">已选文件</p>
        </div>
        <div v-if="!groupedSelectedFiles.length" class="flex min-h-[120px] items-center justify-center text-center text-xs text-gray-500 dark:text-gray-400">
          尚未选择文件
        </div>
        <div v-else class="space-y-3">
          <div v-for="group in groupedSelectedFiles" :key="group.key" class="rounded-lg border border-gray-200/80 bg-white/70 p-2 dark:border-gray-800 dark:bg-gray-950/30">
            <div class="mb-1 flex flex-wrap items-center gap-2">
              <UIcon name="i-lucide-folder-tree" class="h-3.5 w-3.5 shrink-0 text-gray-400" />
              <p class="min-w-0 flex-1 truncate text-xs font-semibold text-gray-700 dark:text-gray-200" :title="group.label">{{ group.label }}</p>
              <UBadge color="neutral" variant="subtle" size="sm">{{ group.files.length }} 个</UBadge>
              <UButton v-if="helpers.groupHasOverride(group)" label="应用到同组" icon="i-lucide-copy-check" color="primary" variant="soft" size="xs" @click="helpers.applyGroupOverride(group)" />
            </div>
            <div class="space-y-1">
              <button
                v-for="file in group.files"
                :key="helpers.fileSelectionKey(file)"
                type="button"
                class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-primary-50 dark:hover:bg-primary-950/30"
                :class="overrideEditKey === helpers.fileSelectionKey(file) ? 'bg-primary-50 ring-1 ring-primary-200 dark:bg-primary-950/30 dark:ring-primary-900' : ''"
                @click="helpers.openFileOverride(helpers.fileSelectionKey(file))"
              >
                <UIcon :name="helpers.isSubtitleSelection(file) ? 'i-lucide-file-text' : 'i-lucide-video'" class="h-3.5 w-3.5 shrink-0" :class="helpers.isSubtitleSelection(file) ? 'app-text-info' : 'text-gray-400'" />
                <div class="min-w-0 flex-1">
                  <p class="truncate text-xs text-gray-700 dark:text-gray-200">{{ file.name }}</p>
                  <p class="truncate text-[12px] text-gray-400 dark:text-gray-500">{{ file.path }}</p>
                </div>
                <UBadge v-if="fileOverrides[helpers.fileSelectionKey(file)]" color="primary" variant="subtle" size="sm">{{ helpers.overrideSummary(fileOverrides[helpers.fileSelectionKey(file)]) }}</UBadge>
                <UIcon name="i-lucide-sliders-horizontal" class="h-3.5 w-3.5 shrink-0 text-gray-400" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="overrideEditKey" class="rounded-lg border border-primary-200 bg-primary-50/40 p-3 dark:border-primary-900/50 dark:bg-primary-950/20">
        <div class="mb-2 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="text-xs font-semibold text-primary-900 dark:text-primary-200">单文件覆盖</p>
            <p class="truncate text-[12px] text-primary-700 dark:text-primary-300" :title="currentOverrideFile?.path">{{ currentOverrideFile?.name || '当前文件' }}</p>
          </div>
          <UButton label="关闭" icon="i-lucide-x" color="neutral" variant="ghost" size="xs" @click="emit('close-override')" />
        </div>
        <div v-if="overrideTracksLoading" class="flex min-h-[100px] items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <UIcon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" />
          正在读取轨道...
        </div>
        <div v-else-if="overrideTracksError" class="app-info-banner app-info-error">{{ overrideTracksError }}</div>
        <div v-else class="space-y-3">
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <UFormField label="轨道来源">
              <USelect v-model="overrideSourceType" :items="overrideSourceOptions" class="w-full" />
            </UFormField>
            <UFormField v-if="overrideSourceType === 'embedded' || overrideSourceType === 'ocr'" label="字幕轨道">
              <USelect v-model="overrideTrackIndex" :items="overrideTrackOptions" class="w-full" />
            </UFormField>
            <UFormField v-else-if="overrideSourceType === 'asr'" label="音频轨道">
              <USelect v-model="overrideTrackIndex" :items="overrideAudioTrackOptions" class="w-full" />
            </UFormField>
          </div>
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <UFormField label="字幕语言优先">
              <USelect v-model="overrideSubtitleLanguage" :items="trackLanguageOptions" class="w-full" />
            </UFormField>
            <UFormField label="音轨语言优先">
              <USelect v-model="overrideAudioLanguage" :items="trackLanguageOptions" class="w-full" />
            </UFormField>
          </div>
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <UFormField label="目标语言">
              <USelect v-model="overrideTargetLanguage" :items="LANGUAGE_OPTIONS" class="w-full" />
            </UFormField>
            <UFormField label="输出模式">
              <USelect v-model="overrideOutputMode" :items="outputModeItems" class="w-full" />
            </UFormField>
            <UFormField label="字幕格式">
              <USelect v-model="overrideSubtitleFormat" :items="subtitleFormatItems" class="w-full" />
            </UFormField>
            <UFormField label="双语布局">
              <USelect v-model="overrideBilingualLayout" :items="bilingualLayoutItems" :disabled="overrideOutputMode !== 'bilingual'" class="w-full" />
            </UFormField>
          </div>
          <UFormField label="翻译风格">
            <USelect v-model="overrideStylePreset" :items="styleOptions" class="w-full" :disabled="overrideOutputMode === 'original'" />
          </UFormField>
          <SubtitleStyleEditor
            :model-value="overrideSubtitleStyle"
            :output-mode="overrideOutputMode"
            :subtitle-format="overrideSubtitleFormat"
            :bilingual-layout="overrideBilingualLayout"
            compact
            batch
            :show-preview="false"
            @update:model-value="emit('update-override-subtitle-style', $event)"
          />
          <div class="flex flex-wrap justify-end gap-2">
            <UButton label="仅此文件" icon="i-lucide-file-check" color="neutral" variant="soft" size="xs" @click="emit('close-override')" />
            <UButton label="应用到同组" icon="i-lucide-copy-check" color="primary" variant="soft" size="xs" @click="emit('apply-current-override-to-group')" />
          </div>
        </div>
      </div>

      <div class="app-card-muted p-3">
        <p class="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-200">输出与翻译默认</p>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <UFormField label="目标语言">
            <USelect v-model="options.targetLanguage" :items="LANGUAGE_OPTIONS" class="w-full" :disabled="options.outputMode === 'original'" />
          </UFormField>
          <UFormField label="翻译风格">
            <USelect v-model="options.stylePreset" :items="styleOptions" class="w-full" :disabled="options.outputMode === 'original'" />
          </UFormField>
          <UFormField label="输出模式">
            <USelect v-model="options.outputMode" :items="outputModeItems" class="w-full" />
          </UFormField>
          <UFormField label="字幕格式">
            <USelect v-model="options.subtitleFormat" :items="subtitleFormatItems" class="w-full" />
          </UFormField>
          <UFormField label="双语布局" class="sm:col-span-2">
            <USelect v-model="options.bilingualLayout" :items="bilingualLayoutItems" :disabled="options.outputMode !== 'bilingual'" class="w-full" />
          </UFormField>
        </div>
      </div>

      <SubtitleStyleEditor
        :model-value="options.subtitleStyle"
        :output-mode="options.outputMode"
        :subtitle-format="options.subtitleFormat"
        :bilingual-layout="options.bilingualLayout"
        compact
        batch
        :show-preview="false"
        @update:model-value="emit('update-subtitle-style', $event)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { LANGUAGE_OPTIONS } from '~~/shared/languages'
import type { FileNode } from '~~/types'

const SubtitleStyleEditor = defineAsyncComponent(() => import('../SubtitleStyleEditor.vue'))

interface BatchHelpers {
  fileSelectionKey: (node: FileNode) => string
  isSubtitleSelection: (node: FileNode) => boolean
  groupHasOverride: (group: any) => boolean
  applyGroupOverride: (group: any) => void
  openFileOverride: (key: string) => void
  overrideSummary: (override: any) => string
}

defineProps<{
  selectedFileCount: number
  groupedSelectedFiles: any[]
  fileOverrides: Record<string, any>
  overrideEditKey: string
  currentOverrideFile: any
  overrideTracksLoading: boolean
  overrideTracksError: string
  overrideSourceOptions: any[]
  overrideTrackOptions: any[]
  overrideAudioTrackOptions: any[]
  trackLanguageOptions: any[]
  styleOptions: any[]
  outputModeItems: any[]
  subtitleFormatItems: any[]
  bilingualLayoutItems: any[]
  options: Record<string, any>
  helpers: BatchHelpers
}>()

const overrideSourceType = defineModel<any>('overrideSourceType', { required: true })
const overrideTrackIndex = defineModel<any>('overrideTrackIndex', { required: true })
const overrideSubtitleLanguage = defineModel<any>('overrideSubtitleLanguage', { required: true })
const overrideAudioLanguage = defineModel<any>('overrideAudioLanguage', { required: true })
const overrideTargetLanguage = defineModel<any>('overrideTargetLanguage', { required: true })
const overrideOutputMode = defineModel<any>('overrideOutputMode', { required: true })
const overrideSubtitleFormat = defineModel<any>('overrideSubtitleFormat', { required: true })
const overrideBilingualLayout = defineModel<any>('overrideBilingualLayout', { required: true })
const overrideStylePreset = defineModel<any>('overrideStylePreset', { required: true })
const overrideSubtitleStyle = defineModel<any>('overrideSubtitleStyle', { required: true })

const emit = defineEmits<{
  'clear-selection': []
  'close-override': []
  'apply-current-override-to-group': []
  'update-override-subtitle-style': [value: any]
  'update-subtitle-style': [value: any]
}>()
</script>
