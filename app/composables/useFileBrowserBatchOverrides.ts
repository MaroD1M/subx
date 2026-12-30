import type { Ref } from 'vue'
import type { BatchFileOverride, FileNode, SubtitleOutputStyle, TrackPolicy } from '~~/types'
import { normalizeSubtitleStyle } from '~~/shared/subtitleStyles'
import { batchOverrideSummary, mergeBatchFileOverride, trackSignature } from '~~/shared/batchOverrides'

interface FileBrowserBatchOverridesDeps {
  selectedFileMeta: Ref<Map<string, FileNode>>
  fileSelectionKey: (node: FileNode) => string
  groupKeyForFile: (node: FileNode) => string
  collectSelectedFiles: () => FileNode[]
  options: Ref<any>
  appConfig: Ref<any>
  isBitmapCodec: (codec: string) => boolean
}

export function useFileBrowserBatchOverrides(deps: FileBrowserBatchOverridesDeps) {
  const {
    selectedFileMeta,
    fileSelectionKey,
    groupKeyForFile,
    collectSelectedFiles,
    options,
    appConfig,
    isBitmapCodec
  } = deps
  const toast = useToast()

  const fileOverrides = ref<Record<string, BatchFileOverride>>({})
  const overrideEditKey = ref('')
  const overrideTracks = ref<any[]>([])
  const overrideAudioTracks = ref<any[]>([])
  const overrideTracksLoading = ref(false)
  const overrideTracksError = ref('')
  const trackProbeCache = ref<Record<string, { tracks: any[], audioTracks: any[] }>>({})
  const overrideSourceOptions = [
    { label: '继承批量默认', value: '' },
    { label: '内嵌字幕', value: 'embedded' },
    { label: '图像字幕 OCR', value: 'ocr' },
    { label: '语音识别 ASR', value: 'asr' }
  ]

  const currentOverrideFile = computed(() => overrideEditKey.value ? selectedFileMeta.value.get(overrideEditKey.value) || null : null)
  const currentOverride = computed<BatchFileOverride>(() => overrideEditKey.value ? (fileOverrides.value[overrideEditKey.value] || {}) : {})

  function updateFileOverride(key: string, patch: Partial<BatchFileOverride>) {
    fileOverrides.value = {
      ...fileOverrides.value,
      [key]: mergeBatchFileOverride(fileOverrides.value[key], patch)
    }
  }

  function updateCurrentOverride(patch: Partial<BatchFileOverride>) {
    if (!overrideEditKey.value) return
    updateFileOverride(overrideEditKey.value, patch)
  }

  function updateOverrideTrackPolicy(patch: Partial<TrackPolicy>) {
    if (!overrideEditKey.value) return
    const next: Partial<TrackPolicy> = { ...(currentOverride.value.trackPolicy || {}), ...patch }
    for (const field of Object.keys(next) as Array<keyof TrackPolicy>) {
      if (next[field] === undefined || next[field] === '') delete next[field]
    }
    updateCurrentOverride({ trackPolicy: Object.keys(next).length ? next : undefined })
  }

  function resetFileOverrides() {
    fileOverrides.value = {}
    trackProbeCache.value = {}
    overrideEditKey.value = ''
    overrideTracks.value = []
    overrideAudioTracks.value = []
    overrideTracksError.value = ''
    overrideTracksLoading.value = false
  }

  function closeFileOverride() {
    overrideEditKey.value = ''
  }

  const overrideTrackOptions = computed(() => overrideTracks.value.map((track: any) => {
    const ocrAvailable = isBitmapCodec(track.codec) && appConfig.value?.ocrEnabled
    return {
      label: `#${track.index} (${track.codec}) ${track.language || 'und'}${track.isForced ? ' [强制]' : track.isDefault ? ' [默认]' : ''}${ocrAvailable ? ' [OCR]' : ''}`,
      value: track.index,
      disabled: !track.isSupported && !ocrAvailable
    }
  }))
  const overrideAudioTrackOptions = computed(() => overrideAudioTracks.value.map((track: any) => ({
    label: `#${track.index} (${track.codec}) ${track.language || 'und'}${track.channels ? ` · ${track.channels}ch` : ''}`,
    value: track.index
  })))

  const overrideSourceType = computed({
    get: () => currentOverride.value.sourceType || '',
    set: (value: string) => {
      const patch: Partial<BatchFileOverride> = { sourceType: value ? value as BatchFileOverride['sourceType'] : undefined }
      if (!value) {
        patch.trackIndex = undefined
      } else if (value === 'asr') {
        const firstAudio = overrideAudioTracks.value.find((track: any) => track.isDefault) || overrideAudioTracks.value[0]
        if (!firstAudio) {
          toast.add({ title: '没有可用音频轨', description: '该文件未发现音频轨道，无法指定 ASR。', color: 'warning' })
          return
        }
        patch.trackIndex = firstAudio.index
      } else if (value === 'ocr') {
        if (!appConfig.value?.ocrEnabled) {
          toast.add({ title: 'OCR 未启用', description: '请先在设置中启用图像字幕 OCR。', color: 'warning' })
          return
        }
        const bitmapTrack = overrideTracks.value.find((track: any) => isBitmapCodec(track.codec) && appConfig.value?.ocrEnabled)
        if (!bitmapTrack) {
          toast.add({ title: '没有可用的图像字幕轨', description: '该文件未发现可 OCR 的图像字幕轨道。', color: 'warning' })
          return
        }
        patch.trackIndex = bitmapTrack.index
      } else {
        const firstText = overrideTracks.value.find((track: any) => track.isSupported && !track.isForced)
          || overrideTracks.value.find((track: any) => track.isSupported)
        if (!firstText) {
          toast.add({ title: '没有可用文本字幕轨', description: '该文件未发现受支持的文本字幕轨道。', color: 'warning' })
          return
        }
        patch.trackIndex = firstText.index
      }
      updateCurrentOverride(patch)
    }
  })

  const overrideTrackIndex = computed({
    get: () => currentOverride.value.trackIndex ?? '',
    set: (value: any) => updateCurrentOverride({ trackIndex: value === '' || value == null ? undefined : Number(value) })
  })

  const overrideSubtitleLanguage = computed({
    get: () => currentOverride.value.trackPolicy?.subtitleLanguage || 'auto',
    set: (value: string) => updateOverrideTrackPolicy({ subtitleLanguage: value === 'auto' ? undefined : value })
  })

  const overrideAudioLanguage = computed({
    get: () => currentOverride.value.trackPolicy?.audioLanguage || 'auto',
    set: (value: string) => updateOverrideTrackPolicy({ audioLanguage: value === 'auto' ? undefined : value })
  })

  const overrideTargetLanguage = computed({
    get: () => currentOverride.value.targetLanguage || options.value.targetLanguage,
    set: (value: string) => updateCurrentOverride({ targetLanguage: value })
  })

  const overrideOutputMode = computed({
    get: () => currentOverride.value.outputMode || options.value.outputMode,
    set: (value: BatchFileOverride['outputMode']) => updateCurrentOverride({ outputMode: value })
  })

  const overrideSubtitleFormat = computed({
    get: () => currentOverride.value.subtitleFormat || options.value.subtitleFormat,
    set: (value: BatchFileOverride['subtitleFormat']) => updateCurrentOverride({ subtitleFormat: value })
  })

  const overrideBilingualLayout = computed({
    get: () => currentOverride.value.bilingualLayout || options.value.bilingualLayout,
    set: (value: BatchFileOverride['bilingualLayout']) => updateCurrentOverride({ bilingualLayout: value })
  })

  const overrideStylePreset = computed({
    get: () => currentOverride.value.stylePreset || options.value.stylePreset,
    set: (value: string) => updateCurrentOverride({ stylePreset: value })
  })

  const overrideSubtitleStyle = computed(() => normalizeSubtitleStyle(
    currentOverride.value.subtitleStyle || options.value.subtitleStyle,
    overrideOutputMode.value
  ))

  function updateOverrideSubtitleStyle(value: SubtitleOutputStyle) {
    const normalized = normalizeSubtitleStyle(value, overrideOutputMode.value)
    updateCurrentOverride({ subtitleStyle: normalized, subtitleStylePreset: normalized.presetId })
  }

  function overrideSummary(override?: BatchFileOverride) {
    return batchOverrideSummary(override)
  }

  function groupHasOverride(group: { files: FileNode[] }) {
    return group.files.some(file => Boolean(fileOverrides.value[fileSelectionKey(file)]))
  }

  function applyOverrideToGroup(fromKey: string, override: BatchFileOverride) {
    const sourceMeta = selectedFileMeta.value.get(fromKey)
    if (!sourceMeta) return
    const groupKey = groupKeyForFile(sourceMeta)
    const members = collectSelectedFiles().filter(file => groupKeyForFile(file) === groupKey)
    const sourceCache = trackProbeCache.value[fromKey]
    let missing = 0
    for (const member of members) {
      const key = fileSelectionKey(member)
      if (key === fromKey) continue
      if ((override.sourceType === 'embedded' || override.sourceType === 'ocr') && override.trackIndex != null) {
        const cache = trackProbeCache.value[key]
        if (cache) {
          const track = cache.tracks.find((item: any) => item.index === override.trackIndex)
          const sourceTrack = sourceCache?.tracks.find((item: any) => item.index === override.trackIndex)
          if (!track || (!track.isSupported && !(isBitmapCodec(track.codec) && appConfig.value?.ocrEnabled))) missing += 1
          else if (sourceTrack && trackSignature(sourceTrack) !== trackSignature(track)) missing += 1
        }
      } else if (override.sourceType === 'asr' && override.trackIndex != null) {
        const cache = trackProbeCache.value[key]
        if (cache && !cache.audioTracks.some((item: any) => item.index === override.trackIndex)) missing += 1
      }
      updateFileOverride(key, override)
    }
    toast.add({
      title: missing ? '轨道不一致' : '已应用到同组',
      description: missing
        ? `同组有 ${missing} 个文件缺少兼容轨道，将按批量默认策略回退`
        : `已将设置应用到同组 ${members.length} 个文件`,
      color: missing ? 'warning' : 'success'
    })
  }

  function applyGroupOverride(group: { files: FileNode[] }) {
    const source = group.files.find(file => fileOverrides.value[fileSelectionKey(file)])
    if (!source) return
    const key = fileSelectionKey(source)
    applyOverrideToGroup(key, fileOverrides.value[key] || {})
  }

  function applyCurrentOverrideToGroup() {
    if (!overrideEditKey.value) return
    applyOverrideToGroup(overrideEditKey.value, fileOverrides.value[overrideEditKey.value] || {})
  }

  return {
    fileOverrides,
    overrideEditKey,
    overrideTracks,
    overrideAudioTracks,
    overrideTracksLoading,
    overrideTracksError,
    trackProbeCache,
    overrideSourceOptions,
    currentOverrideFile,
    currentOverride,
    updateFileOverride,
    updateCurrentOverride,
    updateOverrideTrackPolicy,
    resetFileOverrides,
    closeFileOverride,
    overrideTrackOptions,
    overrideAudioTrackOptions,
    overrideSourceType,
    overrideTrackIndex,
    overrideSubtitleLanguage,
    overrideAudioLanguage,
    overrideTargetLanguage,
    overrideOutputMode,
    overrideSubtitleFormat,
    overrideBilingualLayout,
    overrideStylePreset,
    overrideSubtitleStyle,
    updateOverrideSubtitleStyle,
    overrideSummary,
    groupHasOverride,
    applyOverrideToGroup,
    applyGroupOverride,
    applyCurrentOverrideToGroup
  }
}
