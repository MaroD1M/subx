import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { SubtitleOutputStyle } from '~~/types'
import { BILINGUAL_LAYOUT_OPTIONS, SUBTITLE_FORMAT_OPTIONS } from '~~/shared/taskLabels'
import {
  getSubtitleStylePresetOptions,
  normalizeSubtitleStyle,
  normalizeSubtitleStylePreset
} from '~~/shared/subtitleStyles'
import {
  buildReviewExportBody,
  buildReviewPreviewQuery,
  resolveReviewExportStyle,
  resolveReviewTaskExportSettings,
  type ReviewBilingualLayout,
  type ReviewExportFormat,
  type ReviewExportMode
} from '~~/shared/reviewExport'

interface ReviewExportOptions {
  taskId: string
  toast: { add: (options: any) => void }
  bilingualLayout: Ref<ReviewBilingualLayout>
  ensureAllSaved: (action: string) => Promise<boolean>
  isBusy: () => boolean
  showDesktopPreview: () => void
  navigateToTask: () => void | Promise<void>
}

export function useReviewExport(options: ReviewExportOptions) {
  const {
    taskId,
    toast,
    bilingualLayout,
    ensureAllSaved,
    isBusy,
    showDesktopPreview,
    navigateToTask
  } = options

  const exporting = ref(false)
  const exportSettingsOpen = ref(false)
  const previewLoading = ref(false)
  let previewRequestId = 0
  let previewDebounceTimer: ReturnType<typeof setTimeout> | null = null
  const previewContent = ref('')
  const previewOpen = ref(false)
  const previewFormat = ref<ReviewExportFormat>('srt')
  const exportMode = ref<ReviewExportMode>('translated')
  const exportStyle = ref<string>('mono_clean')
  const exportFormat = ref<ReviewExportFormat>('srt')
  const taskSubtitleStyle = ref<SubtitleOutputStyle | undefined>()
  const styleDrawerOpen = ref(false)

  const previewFormatItems = [
    { label: 'SRT', value: 'srt' },
    { label: 'ASS', value: 'ass' },
    { label: 'VTT', value: 'vtt' },
    { label: 'TTML', value: 'ttml' }
  ]

  const exportModeItems = [
    { label: '仅译文', value: 'translated' },
    { label: '双语', value: 'bilingual' },
    { label: '仅原文', value: 'original' }
  ]

  const exportStyleItems = computed(() => getSubtitleStylePresetOptions(exportMode.value))
  const exportSubtitleStyle = computed<SubtitleOutputStyle>(() => (
    resolveReviewExportStyle(taskSubtitleStyle.value, exportStyle.value, exportMode.value)
  ))
  const exportFormatItems = SUBTITLE_FORMAT_OPTIONS
  const bilingualLayoutItems = BILINGUAL_LAYOUT_OPTIONS

  function updateExportStyle(value: SubtitleOutputStyle) {
    const normalized = normalizeSubtitleStyle(value, exportMode.value)
    taskSubtitleStyle.value = normalized
    exportStyle.value = normalized.presetId
    schedulePreview()
  }

  function cancelPendingPreview() {
    if (previewDebounceTimer) {
      clearTimeout(previewDebounceTimer)
      previewDebounceTimer = null
    }
  }

  onScopeDispose(() => {
    cancelPendingPreview()
    previewRequestId += 1
  })

  async function loadPreview() {
    cancelPendingPreview()
    const requestId = ++previewRequestId
    previewLoading.value = true
    try {
      const res: any = await $fetch(`/api/tasks/${taskId}/review-preview`, {
        query: buildReviewPreviewQuery({
          format: previewFormat.value,
          bilingualLayout: bilingualLayout.value,
          outputMode: exportMode.value,
          subtitleStylePreset: exportStyle.value,
          subtitleStyle: exportSubtitleStyle.value
        })
      })
      if (requestId === previewRequestId) previewContent.value = res.content || ''
    } catch (error: any) {
      if (requestId === previewRequestId) {
        toast.add({ title: '预览生成失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
      }
    } finally {
      if (requestId === previewRequestId) previewLoading.value = false
    }
  }

  function schedulePreview() {
    cancelPendingPreview()
    previewDebounceTimer = setTimeout(() => {
      previewDebounceTimer = null
      void loadPreview()
    }, 120)
  }

  function openPreview() {
    const desktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches
    if (desktop) {
      showDesktopPreview()
      return
    }
    previewOpen.value = true
    loadPreview()
  }

  function applyTaskExportSettings(task: any) {
    const settings = resolveReviewTaskExportSettings(task)
    exportMode.value = settings.outputMode
    taskSubtitleStyle.value = settings.subtitleStyle
    exportStyle.value = settings.subtitleStylePreset
    exportFormat.value = settings.subtitleFormat
  }

  async function exportReviewed() {
    if (isBusy()) {
      toast.add({ title: '操作进行中', description: '请等待当前保存、导出或重译完成后再导出。', color: 'warning' })
      return
    }
    exporting.value = true
    try {
      if (!(await ensureAllSaved('导出'))) return
      const result: any = await $fetch(`/api/tasks/${taskId}/review-export`, {
        method: 'POST',
        body: buildReviewExportBody({
          outputMode: exportMode.value,
          subtitleStylePreset: exportStyle.value,
          subtitleStyle: exportSubtitleStyle.value,
          subtitleFormat: exportFormat.value,
          bilingualLayout: bilingualLayout.value
        })
      })
      toast.add({
        title: '已保存并导出最终字幕',
        description: result?.backupPath ? '字幕文件已生成；原同名文件已自动备份。' : '字幕文件已生成，任务将标记为完成。',
        color: 'success'
      })
      await navigateToTask()
    } catch (error: any) {
      toast.add({ title: '导出失败', description: error?.data?.message || error?.message || '请稍后重试', color: 'error' })
    } finally {
      exporting.value = false
    }
  }

  watch(previewFormat, () => {
    schedulePreview()
  })

  watch(bilingualLayout, () => {
    schedulePreview()
  })

  watch(exportMode, (mode) => {
    const next = normalizeSubtitleStylePreset(exportStyle.value, mode)
    if (next !== exportStyle.value) {
      exportStyle.value = next
      taskSubtitleStyle.value = undefined
    }
    schedulePreview()
  })

  watch(exportStyle, () => {
    schedulePreview()
  })

  return {
    exporting,
    exportSettingsOpen,
    previewLoading,
    previewContent,
    previewOpen,
    previewFormat,
    exportMode,
    exportStyle,
    exportFormat,
    styleDrawerOpen,
    previewFormatItems,
    exportModeItems,
    exportStyleItems,
    exportSubtitleStyle,
    exportFormatItems,
    bilingualLayoutItems,
    updateExportStyle,
    loadPreview,
    schedulePreview,
    openPreview,
    applyTaskExportSettings,
    exportReviewed,
    cancelPendingPreview
  }
}
