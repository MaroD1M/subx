<template>
  <div class="space-y-4">
    <TouchPageHeader
      eyebrow="配置任务"
      :title="fileName || '配置文件'"
      :description="rootName ? `${rootName} · ${filePath}` : filePath"
      back-to="/touch"
      back-label="返回文件列表"
    />

    <div v-if="loading" class="space-y-3">
      <div class="touch-section space-y-3">
        <div class="skeleton h-5 w-32" />
        <div class="skeleton h-16 w-full" />
        <div class="skeleton h-16 w-full" />
      </div>
      <div class="touch-section space-y-3">
        <div class="skeleton h-5 w-24" />
        <div class="skeleton h-12 w-full" />
        <div class="skeleton h-12 w-full" />
      </div>
    </div>

    <div v-else-if="loadError" class="app-info-banner app-info-error flex-col items-stretch gap-3 p-4">
      <div>
        <p class="font-semibold">无法加载文件信息</p>
        <p class="mt-1 break-all text-xs opacity-85">{{ loadError }}</p>
      </div>
      <div class="flex gap-2">
        <UButton label="重试" icon="i-lucide-refresh-cw" size="md" color="error" variant="soft" @click="load" />
        <UButton label="返回文件列表" size="md" color="neutral" variant="soft" to="/touch" />
      </div>
    </div>

    <template v-else>
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
      <section v-if="!isSubtitleFile" class="touch-section space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h2 class="app-section-title">字幕与轨道</h2>
            <p class="app-caption mt-0.5">选择用于翻译的字幕轨；必要时可切换语音识别。</p>
          </div>
          <span v-if="selectedTrackIndex !== null && !useAsr" class="app-pill app-pill-primary shrink-0">轨道 #{{ selectedTrackIndex }}</span>
        </div>

        <div v-if="pendingTracks" class="flex min-h-32 flex-col items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <UIcon name="i-lucide-loader-2" class="h-6 w-6 animate-spin text-primary-600" />
          正在分析视频轨道...
        </div>

        <div v-else-if="tracksLoadError" class="app-info-banner app-info-error flex-col items-stretch gap-2">
          <div class="min-w-0">
            <p class="font-medium">轨道加载失败</p>
            <p class="mt-0.5 break-all opacity-85">{{ tracksLoadError }}</p>
          </div>
          <UButton label="重试" icon="i-lucide-refresh-cw" size="md" color="error" variant="soft" @click="load" />
        </div>

        <template v-else>
          <div v-if="trackOptions.length" class="space-y-2" role="radiogroup" aria-label="字幕轨道">
            <button
              v-for="track in trackOptions"
              :key="track.value"
              type="button"
              role="radio"
              :aria-checked="!useAsr && selectedTrackIndex === track.value"
              :disabled="track.disabled || useAsr"
              class="flex min-h-[4rem] w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-50"
              :class="!useAsr && selectedTrackIndex === track.value
                ? 'border-primary-400 bg-primary-50/70 text-primary-900 dark:border-primary-700 dark:bg-primary-950/35 dark:text-primary-100'
                : 'border-[color:var(--border-soft)] bg-[var(--surface-raised)] text-gray-700 dark:text-gray-200'"
              @click="selectedTrackIndex = track.value"
            >
              <span class="shrink-0 font-mono text-sm font-semibold text-primary-700 dark:text-primary-300">#{{ track.index }}</span>
              <span class="min-w-0 flex-1">
                <span class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span class="text-sm font-semibold">{{ track.language }}</span>
                  <span class="font-mono text-xs text-gray-500 dark:text-gray-400">{{ track.codec }}</span>
                  <span v-if="track.isDefault" class="app-pill app-pill-info">默认</span>
                  <span v-if="track.isForced" class="app-pill app-pill-warning">强制</span>
                  <span v-if="track.ocrAvailable" class="app-pill app-pill-primary">OCR</span>
                </span>
                <span v-if="track.title" class="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">{{ track.title }}</span>
                <span v-if="track.disabled && track.unsupportedLabel" class="mt-0.5 block text-xs text-[color:var(--ui-error)]">{{ track.unsupportedLabel }}</span>
              </span>
              <UIcon v-if="!useAsr && selectedTrackIndex === track.value" name="i-lucide-circle-check-big" class="h-5 w-5 shrink-0 text-primary-600 dark:text-primary-300" />
            </button>
          </div>
          <p v-else-if="!audioTracks.length" class="app-caption rounded-xl bg-gray-50 p-3 text-center dark:bg-gray-900/40">未发现可处理的文本字幕轨或音频轨。</p>

          <div v-if="bitmapTracks.length && !appConfig?.ocrEnabled" class="app-info-banner app-info-warning flex-col items-stretch gap-2 text-xs leading-5">
            <p>发现图像字幕轨（PGS / VobSub / DVD），需先启用 OCR 才能使用。</p>
            <UButton label="在桌面端设置中启用 OCR" icon="i-lucide-settings" size="sm" color="warning" variant="soft" class="self-start" :to="{ path: '/settings', query: { desktop: '1' } }" />
          </div>

          <div v-if="audioTracks.length" class="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
            <TouchToggle
              :model-value="useAsr"
              label="使用语音识别"
              :description="asrHint"
              :disabled="!audioTracks.length || !appConfig?.asrEnabled"
              @update:model-value="useAsr = $event"
            />
            <p v-if="!appConfig?.asrEnabled" class="app-caption text-[color:var(--ui-warning)]">请先在完整设置的语音识别中启用 ASR。</p>
            <div v-if="useAsr" class="space-y-2" role="radiogroup" aria-label="音频轨道">
              <button
                v-for="track in audioTrackOptions"
                :key="track.value"
                type="button"
                role="radio"
                :aria-checked="selectedAudioTrackIndex === track.value"
                class="flex min-h-[3.5rem] w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors"
                :class="selectedAudioTrackIndex === track.value
                  ? 'border-primary-400 bg-primary-50/70 dark:border-primary-700 dark:bg-primary-950/35'
                  : 'border-[color:var(--border-soft)] bg-[var(--surface-raised)]'"
                @click="selectedAudioTrackIndex = track.value"
              >
                <span class="shrink-0 font-mono text-sm font-semibold text-primary-700 dark:text-primary-300">#{{ track.index }}</span>
                <span class="min-w-0 flex-1">
                  <span class="flex flex-wrap items-center gap-x-2">
                    <span class="text-sm font-semibold">{{ track.language }}</span>
                    <span class="font-mono text-xs text-gray-500 dark:text-gray-400">{{ track.codec }}</span>
                    <span v-if="track.isDefault" class="app-pill app-pill-info">默认</span>
                    <span v-if="track.channels" class="text-xs text-gray-500 dark:text-gray-400">{{ track.channels }}ch</span>
                  </span>
                  <span v-if="track.title" class="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">{{ track.title }}</span>
                </span>
                <UIcon v-if="selectedAudioTrackIndex === track.value" name="i-lucide-circle-check-big" class="h-5 w-5 shrink-0 text-primary-600 dark:text-primary-300" />
              </button>
            </div>
          </div>
        </template>
      </section>

      <section v-else class="touch-section space-y-3">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="app-section-title">外挂字幕</h2>
            <p class="app-caption mt-0.5">将直接读取该字幕文件进行翻译或重新导出。</p>
          </div>
          <span class="app-pill app-pill-primary shrink-0">已就绪</span>
        </div>
        <div v-if="pendingSubtitle" class="flex min-h-24 items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <UIcon name="i-lucide-loader-2" class="h-5 w-5 animate-spin text-primary-600" />
          正在读取字幕内容...
        </div>
        <div v-else-if="subtitleContentError" class="app-info-banner app-info-error flex-col items-stretch gap-2">
          <p class="break-all">{{ subtitleContentError }}</p>
          <UButton label="重试" icon="i-lucide-refresh-cw" size="md" color="error" variant="soft" @click="load" />
        </div>
        <div v-else-if="subtitlePreview.length" class="space-y-2">
          <p class="text-xs font-medium text-gray-600 dark:text-gray-300">字幕预览（前 {{ Math.min(3, subtitlePreview.length) }} / {{ totalSubtitleEntries }} 条）</p>
          <div v-for="entry in subtitlePreview.slice(0, 3)" :key="entry.id" class="rounded-xl border border-[color:var(--border-soft)] bg-gray-50/70 p-3 dark:bg-gray-900/40">
            <p class="font-mono text-[12px] text-primary-700 dark:text-primary-300">{{ entry.startTime }} · #{{ entry.id }}</p>
            <p class="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-gray-800 dark:text-gray-100">{{ entry.text }}</p>
          </div>
        </div>
        <p v-else class="app-caption rounded-xl bg-gray-50 p-3 text-center dark:bg-gray-900/40">字幕预览为空</p>
      </section>

      <section class="touch-section space-y-4">
        <h2 class="app-section-title">输出设置</h2>
        <div class="space-y-1.5">
          <label for="touch-target-language" class="text-xs font-medium text-gray-600 dark:text-gray-300">目标语言</label>
          <select id="touch-target-language" v-model="options.targetLanguage" class="touch-field" :disabled="options.outputMode === 'original'">
            <option v-for="item in LANGUAGE_OPTIONS" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </div>
        <div>
          <p class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">输出模式</p>
          <TouchSegmented :model-value="options.outputMode" :items="outputModeItems" label="输出模式" @update:model-value="setOutputMode" />
        </div>
        <p v-if="options.outputMode === 'original'" class="app-info-banner app-info-warning text-xs leading-5">
          仅导出原字幕：跳过 AI 翻译，生成带 original 和源语言标记的原字幕文件。
        </p>
        <div>
          <p class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">字幕格式</p>
          <TouchSegmented :model-value="options.subtitleFormat" :items="subtitleFormatItems" label="字幕格式" @update:model-value="setSubtitleFormat" />
        </div>
        <div v-if="options.outputMode === 'bilingual'">
          <p class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">双语布局</p>
          <TouchSegmented :model-value="options.bilingualLayout" :items="bilingualLayoutItems" label="双语布局" @update:model-value="setBilingualLayout" />
        </div>
        <div v-if="options.outputMode !== 'original'" class="space-y-1.5">
          <label for="touch-style-preset-select" class="text-xs font-medium text-gray-600 dark:text-gray-300">翻译风格</label>
          <select id="touch-style-preset-select" v-model="options.stylePreset" class="touch-field">
            <option v-for="item in styleOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
          <p v-if="currentStyle?.description" class="app-caption">{{ currentStyle.description }}</p>
        </div>
      </section>

      <section class="touch-section space-y-4">
        <div>
          <h2 class="app-section-title">翻译上下文</h2>
          <p class="app-caption mt-0.5">可选；会随翻译请求发送给模型，帮助理解剧情、人物和专有名词。</p>
        </div>
        <div class="space-y-1.5">
          <label for="touch-content-title" class="text-xs font-medium text-gray-600 dark:text-gray-300">作品名称</label>
          <input id="touch-content-title" v-model="options.contentTitle" class="touch-field" placeholder="例如：Demo Show S01E01" autocomplete="off">
        </div>
        <div class="space-y-1.5">
          <label for="touch-content-background" class="text-xs font-medium text-gray-600 dark:text-gray-300">剧情背景</label>
          <textarea id="touch-content-background" v-model="options.contentBackground" class="touch-field min-h-[5rem] resize-y leading-6" rows="3" placeholder="可选：本集或本片的剧情背景、人物关系"></textarea>
        </div>
        <div class="space-y-1.5">
          <label for="touch-custom-instructions" class="text-xs font-medium text-gray-600 dark:text-gray-300">额外翻译要求</label>
          <textarea id="touch-custom-instructions" v-model="options.customInstructions" class="touch-field min-h-[5rem] resize-y leading-6" rows="3" placeholder="可选：角色名译法、称呼、语气或避免使用的表达"></textarea>
        </div>
      </section>

      <details class="touch-section lg:col-span-2">
        <summary class="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
          <span>
            <span class="block text-base font-semibold text-gray-900 dark:text-gray-100">字幕样式与预览</span>
            <span class="app-caption mt-0.5 block">字体、字号、颜色、描边、背景与双语行距</span>
          </span>
          <UIcon name="i-lucide-chevron-down" class="h-5 w-5 shrink-0 text-gray-400 transition-transform [details[open]_&]:rotate-180" />
        </summary>
        <div class="mt-4 border-t border-gray-100 pt-4 dark:border-gray-800">
          <TouchSubtitleStyleEditor
            :model-value="options.subtitleStyle"
            :output-mode="options.outputMode"
            :subtitle-format="options.subtitleFormat"
            :bilingual-layout="options.bilingualLayout"
            @update:model-value="updateSubtitleStyle"
          />
        </div>
      </details>

      <div class="touch-action-bar space-y-2 lg:col-span-2">
        <p v-if="!canStartTask && startDisabledReason" class="app-meta text-center">{{ startDisabledReason }}</p>
        <div class="flex gap-2">
          <UButton
            label="加入队列"
            icon="i-lucide-list-plus"
            color="neutral"
            variant="soft"
            size="lg"
            class="min-h-12 flex-1 justify-center"
            :loading="launching === 'queue'"
            :disabled="!canStartTask || Boolean(launching)"
            @click="startTask(true)"
          />
          <UButton
            :label="options.outputMode === 'original' ? '导出字幕' : '开始翻译'"
            icon="i-lucide-sparkles"
            color="primary"
            size="lg"
            class="min-h-12 flex-1 justify-center"
            :loading="launching === 'start'"
            :disabled="!canStartTask || Boolean(launching)"
            @click="startTask(false)"
          />
        </div>
      </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, watch } from 'vue'
import type { FileNode } from '~~/types'
import { LANGUAGE_OPTIONS } from '~~/shared/languages'
import TouchPageHeader from '../../components/touch/TouchPageHeader.vue'
import TouchToggle from '../../components/touch/TouchToggle.vue'
import TouchSegmented from '../../components/touch/TouchSegmented.vue'
import TouchSubtitleStyleEditor from '../../components/touch/TouchSubtitleStyleEditor.vue'
import { useFileBrowserMedia } from '../../composables/useFileBrowserMedia'
import { useFileBrowserTaskLaunch } from '../../composables/useFileBrowserTaskLaunch'

useHead({ title: '配置任务 - SubX 触控端' })

const route = useRoute()
const toast = useToast()
const { data: appConfig } = await useAppConfigData()
const loading = ref(true)
const loadError = ref('')
const selectedFile = ref<FileNode | null>(null)
const activeRootId = ref('')
const readingSubtitle = computed(() => {
  const name = String(selectedFile.value?.name || '').toLowerCase()
  return /\.(srt|vtt|ass|ssa)$/.test(name)
})

const fileName = computed(() => String(selectedFile.value?.name || route.query.path || '').split('/').pop() || '')
const filePath = computed(() => String(selectedFile.value?.path || route.query.path || ''))
const rootName = computed(() => {
  const roots = Array.isArray(appConfig.value?.mediaRoots) ? appConfig.value.mediaRoots : []
  const found = roots.find((root: any) => root.id === (selectedFile.value?.rootId || activeRootId.value))
  return found?.name || '媒体库'
})

const {
  tracks,
  audioTracks,
  pendingTracks,
  tracksLoadError,
  subtitlePreview,
  pendingSubtitle,
  subtitleContentError,
  totalSubtitleEntries,
  selectedTrackIndex,
  selectedAudioTrackIndex,
  useAsr,
  isSubtitleFile,
  bitmapTracks,
  trackOptions,
  audioTrackOptions,
  asrHint,
  resetMediaState,
  loadSubtitlePreview,
  loadTracks
} = useFileBrowserMedia({
  activeRootId,
  selectedFile,
  appConfig,
  isBitmapCodec: codec => /^(hdmv_pgs_subtitle|dvd_subtitle|dvb_subtitle)$/i.test(String(codec || '')),
  toast,
  toastText: { success: '成功', error: '失败' }
})

const rightTab = ref<'tracks' | 'settings' | 'output'>('settings')
const batchMode = ref(false)
const selectedFileCount = ref(0)

const {
  launching,
  options,
  styleOptions,
  outputModeItems,
  subtitleFormatItems,
  bilingualLayoutItems,
  updateSubtitleStyle,
  currentStyle,
  canStartTask,
  startDisabledReason,
  startTask
} = useFileBrowserTaskLaunch({
  appConfig,
  activeRootId,
  selectedFile,
  isSubtitleFile,
  tracks,
  selectedTrackIndex,
  selectedAudioTrackIndex,
  useAsr,
  pendingTracks,
  batchMode,
  selectedFileCount,
  rightTab,
  toast,
  navigateTo: path => navigateTo(path),
  taskPath: taskId => `/touch/task/${taskId}`,
  onQueued: () => { void navigateTo('/touch/history') }
})

let mounted = false
let loadSeq = 0

async function load() {
  const seq = ++loadSeq
  loading.value = true
  loadError.value = ''
  const path = String(route.query.path || '')
  const rootId = String(route.query.rootId || '')
  activeRootId.value = rootId
  if (!path) {
    selectedFile.value = null
    loadError.value = '缺少文件路径，请返回文件列表重新选择。'
    loading.value = false
    return
  }
  const node: FileNode = {
    name: path.split('/').pop() || path,
    path,
    rootId: rootId || 'default',
    isDir: false
  }
  selectedFile.value = node
  resetMediaState()
  try {
    if (readingSubtitle.value) {
      await loadSubtitlePreview(node, () => seq === loadSeq)
    } else {
      await loadTracks(node, () => seq === loadSeq)
    }
  } catch (error: any) {
    if (seq === loadSeq) loadError.value = error?.data?.message || error?.message || '加载失败'
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

function setOutputMode(value: string) {
  if (value === 'translated' || value === 'bilingual' || value === 'original') options.value.outputMode = value
}

function setSubtitleFormat(value: string) {
  if (value === 'srt' || value === 'ass' || value === 'vtt' || value === 'ttml' || value === 'both') options.value.subtitleFormat = value
}

function setBilingualLayout(value: string) {
  if (value === 'translated_first' || value === 'original_first') options.value.bilingualLayout = value
}

onMounted(() => {
  mounted = true
  void load()
})

watch(() => [route.query.rootId, route.query.path], () => {
  if (mounted) void load()
})
</script>
