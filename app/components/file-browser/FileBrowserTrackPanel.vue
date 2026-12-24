<template>
  <div class="app-card-muted p-3">
    <div v-if="isSubtitleFile" class="space-y-2">
      <div v-if="pendingSubtitle" class="flex min-h-[140px] flex-col items-center justify-center">
        <UIcon name="i-lucide-loader-2" class="mb-2 h-6 w-6 animate-spin app-text-info" />
        <p class="app-caption">正在读取字幕内容...</p>
      </div>
      <div v-else-if="subtitleContentError" class="app-info-banner app-info-error flex-col items-stretch gap-2" role="alert">
        <div class="min-w-0">
          <p class="font-medium">字幕内容加载失败</p>
          <p class="mt-0.5 break-all opacity-80">{{ subtitleContentError }}</p>
        </div>
        <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="pendingSubtitle" @click="emit('retry')" />
      </div>
      <div v-else-if="subtitlePreview.length" class="relative">
        <div class="pointer-events-none absolute inset-x-0 top-0 z-10 h-3 bg-gradient-to-b from-gray-50/75 to-transparent dark:from-gray-900/70" />
        <div class="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-2 bg-gradient-to-t from-gray-50/45 to-transparent dark:from-gray-900/45" />
        <div class="max-h-[60dvh] space-y-2 overflow-y-auto pr-1 custom-scrollbar lg:max-h-[calc(100dvh-24rem)]">
          <div v-for="entry in subtitlePreview" :key="entry.id" class="rounded-lg border border-gray-100 bg-white p-2.5 shadow-sm dark:border-gray-700/50 dark:bg-gray-800">
            <div class="mb-1 flex items-center justify-between">
              <span class="rounded bg-[var(--app-info-soft)] px-1.5 py-0.5 font-mono text-xs leading-none text-[var(--ui-info)]">{{ entry.startTime }}</span>
              <span class="text-xs text-neutral-400">#{{ entry.id }}</span>
            </div>
            <p class="whitespace-pre-wrap text-xs leading-relaxed text-gray-700 dark:text-gray-200">{{ entry.text }}</p>
          </div>
          <div v-if="totalSubtitleEntries > subtitlePreview.length" class="py-2 text-center text-xs text-gray-500 dark:text-gray-400">仅预览前 {{ subtitlePreview.length }} 条，共 {{ totalSubtitleEntries }} 条</div>
        </div>
      </div>
      <div v-else class="flex min-h-[140px] flex-col items-center justify-center text-xs text-neutral-400">字幕预览为空</div>
    </div>

    <div v-else-if="pendingTracks" class="flex min-h-[160px] flex-col items-center justify-center">
      <UIcon name="i-lucide-loader-2" class="mb-2 h-6 w-6 animate-spin app-text-info" />
      <p class="app-caption">正在分析视频轨道...</p>
    </div>

    <div v-else-if="tracksLoadError" class="app-info-banner app-info-error flex-col items-stretch gap-2" role="alert">
      <div class="min-w-0">
        <p class="font-medium">字幕轨道加载失败</p>
        <p class="mt-0.5 break-all opacity-80">{{ tracksLoadError }}</p>
      </div>
      <UButton label="重试" icon="i-lucide-refresh-cw" size="xs" color="error" variant="soft" :loading="pendingTracks" @click="emit('retry')" />
    </div>

    <div v-else-if="tracks.length" class="space-y-2">
      <div class="app-caption flex items-center justify-between">
        <span>可处理轨道 {{ tracks.filter((t: any) => t.isSupported || (appConfig?.ocrEnabled && isBitmapCodec(t.codec))).length }} / {{ tracks.length }}</span>
        <span v-if="selectedTrackIndex !== null && !useAsr">当前选择 #{{ selectedTrackIndex }}</span>
        <span v-else-if="useAsr" class="text-primary-600 dark:text-primary-400">已切换为语音识别</span>
      </div>
      <div
        class="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3"
        role="radiogroup"
        aria-label="字幕轨道"
        :aria-disabled="useAsr"
      >
        <button
          v-for="track in trackOptions"
          :id="`subtitle-track-${track.value}`"
          :key="track.value"
          type="button"
          role="radio"
          :aria-checked="!useAsr && selectedTrackIndex === track.value"
          :tabindex="useAsr ? -1 : radioTabindex(trackOptions, selectedTrackIndex, track.value)"
          :disabled="useAsr || track.disabled"
          :title="track.tooltip"
          class="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2.5 py-1.5 text-left text-[13px] leading-5 transition-colors focus-ring disabled:cursor-not-allowed disabled:opacity-70"
          :class="!useAsr && selectedTrackIndex === track.value
            ? 'border-primary-400 bg-primary-50 text-primary-900 shadow-sm dark:border-primary-600 dark:bg-primary-950/30 dark:text-primary-100'
            : 'border-gray-200/80 bg-white/80 text-gray-700 hover:border-primary-200 hover:bg-primary-50/40 dark:border-gray-800 dark:bg-gray-950/40 dark:text-gray-200 dark:hover:border-primary-900 dark:hover:bg-primary-950/20'"
          @click="selectedTrackIndex = track.value"
          @keydown="moveRadioSelection($event, trackOptions, selectedTrackIndex, selectSubtitleTrack, 'subtitle-track')"
        >
          <span class="shrink-0 font-mono text-[13px] font-semibold text-primary-700 dark:text-primary-300">#{{ track.index }}</span>
          <span class="min-w-0 flex-1 truncate font-medium" :title="track.language">{{ track.language }}</span>
          <span class="shrink-0 font-mono text-[12px] text-gray-500 dark:text-gray-400" :title="track.codec">{{ shortCodec(track.codec) }}</span>
          <span v-if="track.isDefault" class="shrink-0 text-[12px] font-medium text-info-600 dark:text-info-400" title="默认">默认</span>
          <span v-if="track.isForced" class="shrink-0 text-[12px] font-medium text-warning-600 dark:text-warning-400" title="强制">强制</span>
          <span v-if="track.ocrAvailable" class="shrink-0 text-[12px] font-medium text-primary-600 dark:text-primary-400" title="OCR 可用">OCR</span>
          <span v-if="track.unsupportedLabel" class="shrink-0 text-[12px] font-medium text-error-600 dark:text-error-400" :title="track.unsupportedLabel">⚠<span class="sr-only">{{ track.unsupportedLabel }}</span></span>
        </button>
      </div>
    </div>

    <div v-else class="flex min-h-[140px] flex-col items-center justify-center text-center text-xs text-neutral-400">
      <template v-if="useAsr">已启用语音识别，将从所选音频轨道生成字幕</template>
      <template v-else>{{ audioTracks.length ? '未发现文本字幕，可使用语音识别' : '未发现可处理的文本字幕或音频轨道' }}</template>
    </div>

    <div v-if="!isSubtitleFile && bitmapTracks.length && !appConfig?.ocrEnabled && !hasSupportedSubtitle" class="app-info-banner app-info-warning mt-3 flex-col items-stretch gap-1">
      <p class="text-xs font-semibold">发现图像字幕</p>
      <p class="text-xs">PGS / VobSub / DVD 需要先在「设置 → 图像字幕 OCR」启用 OCR；单镜像已内置 OCR 服务。</p>
    </div>

    <div v-if="!isSubtitleFile && audioTracks.length" class="mt-3 rounded-lg border border-primary-100 bg-primary-50/60 p-3 dark:border-primary-900/40 dark:bg-primary-500/5">
      <div class="mb-2 flex items-center justify-between gap-2">
        <div>
          <div class="flex flex-wrap items-center gap-1.5">
            <p class="text-xs font-semibold text-primary-800 dark:text-primary-200">语音识别</p>
            <UBadge v-if="useAsr" color="primary" variant="subtle" size="sm">已启用</UBadge>
            <UBadge v-else-if="hasSupportedSubtitle" color="neutral" variant="subtle" size="sm">可选</UBadge>
          </div>
          <p class="text-xs text-primary-800 dark:text-primary-200">{{ asrHint }}</p>
          <p v-if="!appConfig?.asrEnabled" class="mt-1 text-xs app-text-warning">请先在设置中启用语音识别。</p>
          <p v-else-if="!useAsr && !hasSupportedSubtitle && !bitmapTracks.length" class="mt-1 text-xs app-text-warning">当前视频没有可用的文本/图像字幕轨；关闭语音识别后无法创建任务。</p>
        </div>
        <USwitch v-model="useAsr" :disabled="!audioTracks.length || !appConfig?.asrEnabled" aria-label="使用语音识别" />
      </div>
      <div
        v-if="useAsr"
        class="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3"
        role="radiogroup"
        aria-label="音频轨道"
      >
        <button
          v-for="track in audioTrackOptions"
          :id="`audio-track-${track.value}`"
          :key="track.value"
          type="button"
          role="radio"
          :aria-checked="selectedAudioTrackIndex === track.value"
          :tabindex="radioTabindex(audioTrackOptions, selectedAudioTrackIndex, track.value)"
          :title="track.tooltip"
          class="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2.5 py-1.5 text-left text-[13px] leading-5 transition-colors focus-ring"
          :class="selectedAudioTrackIndex === track.value
            ? 'border-primary-400 bg-primary-50 text-primary-900 shadow-sm dark:border-primary-600 dark:bg-primary-950/30 dark:text-primary-100'
            : 'border-gray-200/80 bg-white/80 text-gray-700 hover:border-primary-200 hover:bg-primary-50/40 dark:border-gray-800 dark:bg-gray-950/40 dark:text-gray-200 dark:hover:border-primary-900 dark:hover:bg-primary-950/20'"
          @click="selectedAudioTrackIndex = track.value"
          @keydown="moveRadioSelection($event, audioTrackOptions, selectedAudioTrackIndex, selectAudioTrack, 'audio-track')"
        >
          <span class="shrink-0 font-mono text-[13px] font-semibold text-primary-700 dark:text-primary-300">#{{ track.index }}</span>
          <span class="min-w-0 flex-1 truncate font-medium" :title="track.language">{{ track.language }}</span>
          <span class="shrink-0 font-mono text-[12px] text-gray-500 dark:text-gray-400" :title="track.codec">{{ shortCodec(track.codec) }}</span>
          <span v-if="track.isDefault" class="shrink-0 text-[12px] font-medium text-info-600 dark:text-info-400" title="默认">默认</span>
          <span v-if="track.channels" class="shrink-0 text-[12px] text-gray-500 dark:text-gray-400">{{ track.channels }}ch</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick } from 'vue'
import { isBitmapCodec, shortCodec } from '~~/shared/codec'

defineProps<{
  isSubtitleFile: boolean
  pendingSubtitle: boolean
  subtitleContentError: string
  subtitlePreview: any[]
  totalSubtitleEntries: number
  pendingTracks: boolean
  tracksLoadError: string
  tracks: any[]
  trackOptions: any[]
  audioTracks: any[]
  audioTrackOptions: any[]
  bitmapTracks: any[]
  hasSupportedSubtitle: boolean
  appConfig: any
  asrHint: string
}>()

const selectedTrackIndex = defineModel<number | null>('selectedTrackIndex', { required: true })
const selectedAudioTrackIndex = defineModel<number | null>('selectedAudioTrackIndex', { required: true })
const useAsr = defineModel<boolean>('useAsr', { required: true })

const emit = defineEmits<{ retry: [] }>()

function radioTabindex(list: Array<{ value: number }>, selected: number | null, value: number) {
  const hasSelection = list.some(item => item.value === selected)
  if (hasSelection) return selected === value ? 0 : -1
  return list[0]?.value === value ? 0 : -1
}

function moveRadioSelection(
  event: KeyboardEvent,
  list: Array<{ value: number }>,
  selected: number | null,
  apply: (value: number) => void,
  idPrefix: string
) {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End']
  if (!keys.includes(event.key) || !list.length) return
  event.preventDefault()
  let index = list.findIndex(item => item.value === selected)
  if (index < 0) index = 0
  let next = index
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % list.length
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + list.length) % list.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = list.length - 1
  const item = list[next]
  if (!item) return
  apply(item.value)
  nextTick(() => document.getElementById(`${idPrefix}-${item.value}`)?.focus())
}

function selectSubtitleTrack(value: number) {
  selectedTrackIndex.value = value
}

function selectAudioTrack(value: number) {
  selectedAudioTrackIndex.value = value
}
</script>
