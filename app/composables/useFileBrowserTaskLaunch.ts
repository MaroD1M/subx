import { computed, nextTick, ref, watch, type Ref } from 'vue'
import { STYLE_PRESETS } from '~~/shared/stylePresets'
import { BILINGUAL_LAYOUT_OPTIONS, OUTPUT_MODE_OPTIONS, SUBTITLE_FORMAT_OPTIONS } from '~~/shared/taskLabels'
import { createSubtitleStyle, normalizeSubtitleStyle, normalizeSubtitleStylePreset } from '~~/shared/subtitleStyles'
import { isBitmapCodec } from '~~/shared/codec'
import type { FileNode, SubtitleOutputStyle } from '~~/types'

type RightTab = 'tracks' | 'settings' | 'output'

interface UseFileBrowserTaskLaunchOptions {
  appConfig: Ref<any>
  activeRootId: Ref<string>
  selectedFile: Ref<FileNode | null>
  isSubtitleFile: Ref<boolean>
  tracks: Ref<any[]>
  selectedTrackIndex: Ref<number | null>
  selectedAudioTrackIndex: Ref<number | null>
  useAsr: Ref<boolean>
  pendingTracks: Ref<boolean>
  batchMode: Ref<boolean>
  selectedFileCount: Ref<number>
  rightTab: Ref<RightTab>
  toast: { add: (options: any) => void }
  navigateTo: (path: string) => unknown
  onQueued?: () => void
}

export function useFileBrowserTaskLaunch(deps: UseFileBrowserTaskLaunchOptions) {
  const {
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
    navigateTo,
    onQueued
  } = deps

  const launching = ref<'' | 'queue' | 'start'>('')
  const workflowPopoverOpen = ref(false)
  const fileSearchInput = ref<any>(null)

  const customStylePresets = computed(() => Array.isArray(appConfig.value?.customStylePresets) ? appConfig.value.customStylePresets : [])
  const allStylePresets = computed(() => [...STYLE_PRESETS, ...customStylePresets.value])
  const styleOptions = computed(() => allStylePresets.value.map(s => ({ label: s.name, value: s.id })))
  const outputModeItems = OUTPUT_MODE_OPTIONS
  const subtitleFormatItems = SUBTITLE_FORMAT_OPTIONS
  const bilingualLayoutItems = BILINGUAL_LAYOUT_OPTIONS

  const options = ref({
    stylePreset: 'default',
    targetLanguage: 'zh-CN',
    outputMode: 'translated' as 'translated' | 'bilingual' | 'original',
    subtitleFormat: 'srt' as 'srt' | 'ass' | 'both',
    subtitleStylePreset: 'mono_clean',
    subtitleStyle: createSubtitleStyle('mono_clean', 'translated') as SubtitleOutputStyle,
    bilingualLayout: 'translated_first' as 'translated_first' | 'original_first',
    contentTitle: '',
    contentBackground: '',
    customInstructions: ''
  })

  watch(appConfig, (cfg: any) => {
    if (!cfg) return
    const outputMode = cfg.outputMode || options.value.outputMode || 'translated'
    const subtitleStyle = normalizeSubtitleStyle(cfg.subtitleStyle || cfg.subtitleStylePreset || options.value.subtitleStyle, outputMode)
    options.value = {
      stylePreset: cfg.stylePreset || options.value.stylePreset || 'default',
      targetLanguage: cfg.targetLanguage || options.value.targetLanguage || 'zh-CN',
      outputMode,
      subtitleFormat: cfg.subtitleFormat || options.value.subtitleFormat || 'srt',
      subtitleStylePreset: subtitleStyle.presetId,
      subtitleStyle,
      bilingualLayout: cfg.bilingualLayout || options.value.bilingualLayout || 'translated_first',
      contentTitle: options.value.contentTitle,
      contentBackground: options.value.contentBackground,
      customInstructions: options.value.customInstructions
    }
  }, { immediate: true, once: true })

  watch(() => options.value.outputMode, (mode) => {
    const nextPreset = normalizeSubtitleStylePreset(options.value.subtitleStyle?.presetId || options.value.subtitleStylePreset, mode)
    if (nextPreset === options.value.subtitleStyle?.presetId) return
    options.value.subtitleStyle = createSubtitleStyle(nextPreset, mode)
    options.value.subtitleStylePreset = options.value.subtitleStyle.presetId
  })

  function updateSubtitleStyle(value: SubtitleOutputStyle) {
    const normalized = normalizeSubtitleStyle(value, options.value.outputMode)
    options.value.subtitleStyle = normalized
    options.value.subtitleStylePreset = normalized.presetId
  }

  const currentStyle = computed(() => allStylePresets.value.find(s => s.id === options.value.stylePreset))
  const canStartTask = computed(() => {
    if (!selectedFile.value) return false
    if (isSubtitleFile.value) return true
    if (useAsr.value) return selectedAudioTrackIndex.value !== null && Boolean(appConfig.value?.asrEnabled)
    const track = tracks.value.find((item: any) => item.index === selectedTrackIndex.value)
    if (!track) return false
    return Boolean(track.isSupported || (isBitmapCodec(track.codec) && appConfig.value?.ocrEnabled))
  })

  const startDisabledReason = computed(() => {
    if (launching.value) return launching.value === 'queue' ? '正在加入队列，请稍候。' : '正在创建任务，请稍候。'
    if (!selectedFile.value) return '请先从文件列表选择视频或字幕文件。'
    if (isSubtitleFile.value) return ''
    if (pendingTracks.value) return '正在分析字幕轨道，请稍候。'
    if (useAsr.value) {
      if (!appConfig.value?.asrEnabled) return '请先在设置中启用语音识别。'
      if (selectedAudioTrackIndex.value === null) return '请选择用于语音识别的音频轨道。'
      return ''
    }
    if (!tracks.value.length) return '未找到可处理的字幕轨道，可尝试启用语音识别。'
    const track = tracks.value.find((item: any) => item.index === selectedTrackIndex.value)
    if (!track) return '请选择要翻译的字幕轨道。'
    if (!track.isSupported && !(isBitmapCodec(track.codec) && appConfig.value?.ocrEnabled)) {
      return '所选轨道格式不受支持，请启用图像字幕 OCR 或改用语音识别。'
    }
    return ''
  })

  const workflowStage = computed(() => {
    if (!selectedFile.value) return 1
    return canStartTask.value ? 3 : 2
  })

  const workflowSteps = computed(() => {
    const stage = workflowStage.value
    return [
      { id: 'select', number: 1, label: '选择视频或字幕' },
      { id: 'configure', number: 2, label: '选择轨道与输出设置' },
      { id: 'start', number: 3, label: '开始翻译' }
    ].map((step) => ({
      ...step,
      state: step.number < stage ? 'done' : step.number === stage ? 'current' : 'upcoming'
    }))
  })

  const currentWorkflowStepLabel = computed(() => (
    workflowSteps.value.find(step => step.state === 'current')?.label || '选择视频或字幕'
  ))

  const workflowProgressPercent = computed(() => Math.round((workflowStage.value / workflowSteps.value.length) * 100))
  const workflowStepIcon = computed(() => {
    const step = workflowSteps.value.find(item => item.state === 'current')
    if (step?.id === 'configure') return 'i-lucide-sliders-horizontal'
    if (step?.id === 'start') return 'i-lucide-play'
    return 'i-lucide-folder-search'
  })
  const workflowContextText = computed(() => {
    if (batchMode.value && selectedFileCount.value) return `已选择 ${selectedFileCount.value} 个文件`
    if (selectedFile.value) return `已选择 ${selectedFile.value.name}`
    return '尚未选择文件'
  })

  async function focusFileSearch() {
    workflowPopoverOpen.value = false
    await nextTick()
    await nextTick()
    fileSearchInput.value?.inputRef?.focus?.()
  }

  function selectWorkflowTab(tab: RightTab) {
    rightTab.value = tab
    workflowPopoverOpen.value = false
  }

  function startWorkflowTask() {
    workflowPopoverOpen.value = false
    void startTask(false)
  }

  async function startTask(silent = false) {
    if (!selectedFile.value) return
    if (isSubtitleFile.value) {
      // external subtitle
    } else if (useAsr.value) {
      if (selectedAudioTrackIndex.value === null) return
    } else if (selectedTrackIndex.value === null) {
      return
    }
    const selectedTrack = tracks.value.find((track: any) => track.index === selectedTrackIndex.value)
    const selectedIsOcr = !useAsr.value && isBitmapCodec(selectedTrack?.codec || '')
    launching.value = silent ? 'queue' : 'start'
    try {
      const res = await $fetch<{ taskId?: string, reusedActive?: number }>('/api/task', {
        method: 'POST',
        body: {
          filePath: selectedFile.value.path,
          rootId: selectedFile.value.rootId || activeRootId.value,
          sourceType: isSubtitleFile.value ? 'external' : useAsr.value ? 'asr' : selectedIsOcr ? 'ocr' : 'embedded',
          trackIndex: isSubtitleFile.value ? 0 : useAsr.value ? selectedAudioTrackIndex.value : selectedTrackIndex.value,
          ...options.value
        }
      })
      const reused = Number(res.reusedActive || 0) > 0
      toast.add({
        title: reused ? '已复用运行中任务' : (silent ? '已加入队列' : '任务已创建'),
        description: reused ? '相同文件和输出设置的任务正在运行，已直接打开原任务' : (silent ? '可前往「任务历史」查看进度' : '正在打开任务详情'),
        color: 'success'
      })
      if (silent) {
        onQueued?.()
      } else {
        navigateTo(`/task/${res.taskId}`)
      }
    } catch (e: any) {
      toast.add({ title: '创建失败', description: e?.data?.message || e?.message || '无法开始翻译任务', color: 'error' })
    } finally {
      launching.value = ''
    }
  }

  return {
    launching,
    options,
    customStylePresets,
    allStylePresets,
    styleOptions,
    outputModeItems,
    subtitleFormatItems,
    bilingualLayoutItems,
    updateSubtitleStyle,
    currentStyle,
    canStartTask,
    startDisabledReason,
    workflowStage,
    workflowSteps,
    currentWorkflowStepLabel,
    workflowPopoverOpen,
    fileSearchInput,
    workflowProgressPercent,
    workflowStepIcon,
    workflowContextText,
    focusFileSearch,
    selectWorkflowTab,
    startWorkflowTask,
    startTask
  }
}
