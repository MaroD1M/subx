<template>
  <div class="app-card-muted p-3">
    <div class="space-y-4">
      <div class="space-y-3">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <UFormField label="目标语言">
            <USelect v-model="options.targetLanguage" :items="LANGUAGE_OPTIONS" class="w-full" :disabled="options.outputMode === 'original'" />
          </UFormField>
          <UFormField label="输出模式">
            <USelect v-model="options.outputMode" :items="outputModeItems" class="w-full" />
          </UFormField>
          <UFormField label="字幕格式">
            <USelect v-model="options.subtitleFormat" :items="subtitleFormatItems" class="w-full" />
          </UFormField>
          <UFormField label="双语布局">
            <USelect v-model="options.bilingualLayout" :items="bilingualLayoutItems" :disabled="options.outputMode !== 'bilingual'" class="w-full" />
          </UFormField>
        </div>
        <p v-if="options.outputMode === 'original'" class="text-xs app-text-warning">仅导出原字幕：跳过 AI 翻译，生成 <code>影片名.original.源语言.srt</code>（无法识别语言时为 <code>und</code>）。</p>
        <SubtitleStyleEditor
          v-if="!simpleMode"
          :model-value="options.subtitleStyle"
          :output-mode="options.outputMode"
          :subtitle-format="options.subtitleFormat"
          :bilingual-layout="options.bilingualLayout"
          :preview-source="subtitlePreviewSource"
          @update:model-value="emit('update-subtitle-style', $event)"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { LANGUAGE_OPTIONS } from '~~/shared/languages'

const SubtitleStyleEditor = defineAsyncComponent(() => import('../SubtitleStyleEditor.vue'))

defineProps<{
  simpleMode: boolean
  options: Record<string, any>
  outputModeItems: any[]
  subtitleFormatItems: any[]
  bilingualLayoutItems: any[]
  subtitlePreviewSource: any
}>()

const emit = defineEmits<{
  'update-subtitle-style': [value: any]
}>()
</script>
