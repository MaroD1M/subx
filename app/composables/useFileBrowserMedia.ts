import type { Ref } from 'vue'
import type { FileNode } from '~~/types'

interface FileBrowserMediaDeps {
  activeRootId: Ref<string>
  selectedFile: Ref<FileNode | null>
  appConfig: Ref<any>
  isBitmapCodec: (codec: string) => boolean
  toast: { add: (options: any) => void }
  toastText: { success: string, error: string }
}

export function useFileBrowserMedia(deps: FileBrowserMediaDeps) {
  const { activeRootId, selectedFile, appConfig, isBitmapCodec, toast, toastText } = deps

  const tracks = ref<any[]>([])
  const audioTracks = ref<any[]>([])
  const pendingTracks = ref(false)
  const tracksLoadError = ref('')
  const subtitlePreview = ref<any[]>([])
  const pendingSubtitle = ref(false)
  const subtitleContentError = ref('')
  const totalSubtitleEntries = ref(0)
  const selectedTrackIndex = ref<number | null>(null)
  const selectedAudioTrackIndex = ref<number | null>(null)
  const useAsr = ref(false)

  const isSubtitleFile = computed(() => {
    if (!selectedFile.value) return false
    const name = selectedFile.value.name.toLowerCase()
    return name.endsWith('.srt') || name.endsWith('.vtt') || name.endsWith('.ass') || name.endsWith('.ssa')
  })

  watch(useAsr, (enabled) => {
    if (enabled) {
      if (selectedAudioTrackIndex.value !== null) return
      const firstAudio = audioTracks.value.find((track: any) => track.isDefault) || audioTracks.value[0]
      selectedAudioTrackIndex.value = firstAudio ? firstAudio.index : null
      return
    }

    if (isSubtitleFile.value || selectedTrackIndex.value !== null) return
    const fallback = tracks.value.find((track: any) => track.isSupported && !track.isForced)
      || tracks.value.find((track: any) => track.isSupported)
      || tracks.value.find((track: any) => isBitmapCodec(track.codec) && appConfig.value?.ocrEnabled && !track.isForced)
      || tracks.value.find((track: any) => isBitmapCodec(track.codec) && appConfig.value?.ocrEnabled)
    selectedTrackIndex.value = fallback ? fallback.index : null
  })

  const supportedTracks = computed(() => tracks.value.filter((t: any) => t.isSupported))
  const hasSupportedSubtitle = computed(() => supportedTracks.value.length > 0)
  const bitmapTracks = computed(() => tracks.value.filter((t: any) => isBitmapCodec(t.codec)))
  const asrHint = computed(() => {
    if (useAsr.value) {
      return '已启用：将重新识别所选音频轨道并生成字幕，不复用旧识别检查点，现有文本/图像字幕会被忽略。'
    }
    if (hasSupportedSubtitle.value) {
      return '已有文本字幕。想重新听写，或觉得现有字幕质量不佳？打开开关改用语音识别。'
    }
    if (bitmapTracks.value.length && appConfig.value?.ocrEnabled) {
      return '发现图像字幕，默认使用 OCR；也可以改用语音识别。'
    }
    return '未发现文本字幕，将从音频生成字幕并翻译。'
  })

  const trackOptions = computed(() => tracks.value.map((t: any) => {
    const ocrAvailable = Boolean(isBitmapCodec(t.codec) && appConfig.value?.ocrEnabled)
    const disabled = !t.isSupported && !ocrAvailable
    const language = t.language || 'und'
    const codec = t.codec || 'unknown'
    const unsupportedLabel = disabled ? (isBitmapCodec(t.codec) ? 'OCR 未启用' : '不支持') : ''
    const flags = [
      t.isDefault ? '默认' : '',
      t.isForced ? '强制' : '',
      ocrAvailable ? 'OCR' : '',
      unsupportedLabel
    ].filter(Boolean)
    return {
      value: t.index,
      index: t.index,
      language,
      codec,
      title: t.title || '',
      isDefault: Boolean(t.isDefault),
      isForced: Boolean(t.isForced),
      ocrAvailable,
      disabled,
      unsupportedLabel,
      tooltip: `轨道 #${t.index} · ${language} · ${codec}${t.title ? ` · ${t.title}` : ''}${flags.length ? ` · ${flags.join(' / ')}` : ''}`
    }
  }))

  const audioTrackOptions = computed(() => audioTracks.value.map((t: any) => {
    const language = t.language || 'und'
    const codec = t.codec || 'unknown'
    const flags = [t.isDefault ? '默认' : '', t.channels ? `${t.channels}ch` : ''].filter(Boolean)
    return {
      value: t.index,
      index: t.index,
      language,
      codec,
      title: t.title || '',
      isDefault: Boolean(t.isDefault),
      channels: t.channels || null,
      tooltip: `音频 #${t.index} · ${language} · ${codec}${t.title ? ` · ${t.title}` : ''}${flags.length ? ` · ${flags.join(' / ')}` : ''}`
    }
  }))

  function resetMediaState() {
    tracks.value = []
    audioTracks.value = []
    useAsr.value = false
    selectedAudioTrackIndex.value = null
    subtitlePreview.value = []
    totalSubtitleEntries.value = 0
  }

  async function loadSubtitlePreview(node: FileNode, isCurrent: () => boolean = () => true) {
    selectedTrackIndex.value = 0
    pendingSubtitle.value = true
    subtitleContentError.value = ''
    try {
      const res: any = await $fetch('/api/subtitle-content', { query: { path: node.path, rootId: node.rootId || activeRootId.value } })
      if (!isCurrent()) return
      subtitlePreview.value = res.entries
      totalSubtitleEntries.value = res.total
    } catch (e: any) {
      if (isCurrent()) {
        subtitleContentError.value = e?.data?.message || e?.message || '无法读取字幕内容'
        toast.add({ title: toastText.error, description: subtitleContentError.value, color: 'error' })
      }
    } finally {
      if (isCurrent()) pendingSubtitle.value = false
    }
  }

  async function loadTracks(node: FileNode, isCurrent: () => boolean = () => true) {
    pendingTracks.value = true
    tracksLoadError.value = ''
    try {
      const res: any = await $fetch('/api/tracks', { query: { path: node.path, rootId: node.rootId || activeRootId.value } })
      if (!isCurrent()) return
      tracks.value = res.tracks || []
      audioTracks.value = res.audioTracks || []
      const fullTextTrack = tracks.value.find((t: any) => t.isSupported && !t.isForced)
      const fallbackTextTrack = tracks.value.find((t: any) => t.isSupported)
      const fullBitmapTrack = tracks.value.find((t: any) => isBitmapCodec(t.codec) && appConfig.value?.ocrEnabled && !t.isForced)
      const fallbackBitmapTrack = tracks.value.find((t: any) => isBitmapCodec(t.codec) && appConfig.value?.ocrEnabled)
      const preferredTrack = fullTextTrack || fullBitmapTrack || fallbackTextTrack || fallbackBitmapTrack
      selectedTrackIndex.value = preferredTrack ? preferredTrack.index : null
      const firstAudio = audioTracks.value.find((t: any) => t.isDefault) || audioTracks.value[0]
      selectedAudioTrackIndex.value = firstAudio ? firstAudio.index : null
      useAsr.value = !preferredTrack && Boolean(firstAudio) && Boolean(appConfig.value?.asrEnabled)
    } catch (e: any) {
      if (isCurrent()) {
        tracksLoadError.value = e?.data?.message || e?.message || '无法分析视频轨道'
        toast.add({ title: toastText.error, description: tracksLoadError.value, color: 'error' })
      }
    } finally {
      if (isCurrent()) pendingTracks.value = false
    }
  }

  return {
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
    supportedTracks,
    hasSupportedSubtitle,
    bitmapTracks,
    asrHint,
    trackOptions,
    audioTrackOptions,
    resetMediaState,
    loadSubtitlePreview,
    loadTracks
  }
}
