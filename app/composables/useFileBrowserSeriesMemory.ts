import { computed, reactive, ref, type Ref } from 'vue'
import { useSeriesProfile, type SeriesProfile } from './useSeriesProfile'
import { clientWarn } from '../utils/clientLog'
import type { FileNode } from '~~/types'

interface UseFileBrowserSeriesMemoryOptions {
  activeRootId: Ref<string>
  selectedFile: Ref<FileNode | null>
  isSubtitleFile: Ref<boolean>
  batchMode: Ref<boolean>
  options: Ref<any>
  toast: { add: (options: any) => void }
  toastText: { success: string, error: string }
}

export function useFileBrowserSeriesMemory(deps: UseFileBrowserSeriesMemoryOptions) {
  const { activeRootId, selectedFile, isSubtitleFile, batchMode, options, toast, toastText } = deps

  const {
    profile: seriesProfile,
    inferredTitle: seriesInferredTitle,
    loading: seriesProfileLoading,
    load: loadSeriesProfile,
    save: saveSeriesProfile,
    reset: resetSeriesProfile
  } = useSeriesProfile()

  const seriesMemoryOpen = ref(false)
  const seriesSaving = ref(false)
  const seriesForm = reactive({ title: '', background: '', summary: '' })
  const seriesGlossaryRows = ref<Array<{ key: string, value: string }>>([])
  const autoFilledTitle = ref('')
  const autoFilledBackground = ref('')
  const seriesAutofillSuppressed = ref(false)
  const metadataSearchOpen = ref(false)
  const metadataSearchQuery = ref('')
  const metadataSearching = ref(false)
  const metadataClearing = ref(false)

  const showSeriesMemory = computed(() => !!selectedFile.value && !isSubtitleFile.value && !batchMode.value)

  function applySeriesAutofill(profile: SeriesProfile | null) {
    if (profile && seriesAutofillSuppressed.value) return
    if (!profile) {
      if (autoFilledTitle.value && options.value.contentTitle === autoFilledTitle.value) {
        options.value.contentTitle = ''
        autoFilledTitle.value = ''
      }
      if (autoFilledBackground.value && options.value.contentBackground === autoFilledBackground.value) {
        options.value.contentBackground = ''
        autoFilledBackground.value = ''
      }
      return
    }

    const nextTitle = profile.title || ''
    if (!options.value.contentTitle.trim() || options.value.contentTitle === autoFilledTitle.value) {
      options.value.contentTitle = nextTitle
      autoFilledTitle.value = nextTitle
    }

    const nextBackground = profile.background || ''
    if (!options.value.contentBackground.trim() || options.value.contentBackground === autoFilledBackground.value) {
      options.value.contentBackground = nextBackground
      autoFilledBackground.value = nextBackground
    }
  }

  function resetSeriesMemory() {
    resetSeriesProfile()
    seriesAutofillSuppressed.value = false
    applySeriesAutofill(null)
  }

  function openMetadataSearch() {
    if (!selectedFile.value) return
    metadataSearchQuery.value = ''
    metadataSearchOpen.value = true
  }

  async function searchMetadata() {
    if (!selectedFile.value || metadataSearching.value) return
    metadataSearching.value = true
    try {
      const result: any = await $fetch('/api/metadata/search', {
        method: 'POST',
        body: {
          filePath: selectedFile.value.path,
          rootId: selectedFile.value.rootId || activeRootId.value,
          query: metadataSearchQuery.value.trim() || undefined
        }
      })
      const metadata = result?.metadata
      if (!metadata) throw new Error('未匹配到 TMDB 结果')
      options.value.contentTitle = String(metadata.title || '')
      options.value.contentBackground = String(metadata.overview || '')
      autoFilledTitle.value = options.value.contentTitle
      autoFilledBackground.value = options.value.contentBackground
      seriesAutofillSuppressed.value = true
      metadataSearchOpen.value = false
      toast.add({
        title: '已匹配 TMDB 元数据',
        description: metadata.season && metadata.episode
          ? `${metadata.title} · S${String(metadata.season).padStart(2, '0')}E${String(metadata.episode).padStart(2, '0')}`
          : String(metadata.title || ''),
        color: 'success'
      })
    } catch (error: any) {
      toast.add({ title: 'TMDB 搜索失败', description: error?.data?.message || error?.message || '未匹配到结果', color: 'warning' })
    } finally {
      metadataSearching.value = false
    }
  }

  async function clearMetadataFields() {
    if (metadataClearing.value) return
    metadataClearing.value = true
    const file = selectedFile.value
    const hadSeriesProfile = Boolean(seriesProfile.value)
    try {
      options.value.contentTitle = ''
      options.value.contentBackground = ''
      autoFilledTitle.value = ''
      autoFilledBackground.value = ''
      seriesAutofillSuppressed.value = true

      let seriesCleared = false
      if (file && hadSeriesProfile) {
        try {
          await saveSeriesProfile({
            rootId: file.rootId || activeRootId.value,
            filePath: file.path,
            title: '',
            background: '',
            summary: ''
          })
          seriesCleared = true
        } catch (error) {
          clientWarn('Series', 'Failed to clear series metadata:', error)
        }
      }

      toast.add({
        title: '已清空片名与剧情背景',
        description: hadSeriesProfile
          ? (seriesCleared ? '同时清空了该系列已保存的标题、背景和摘要。' : '当前字段已清空，但系列记忆清理失败，请稍后重试或在“编辑系列记忆”中处理。')
          : '当前任务不会再自动填充，切换文件后恢复系列记忆。',
        color: hadSeriesProfile && !seriesCleared ? 'warning' : 'success'
      })
    } finally {
      metadataClearing.value = false
    }
  }

  async function loadSeriesMemory(node: FileNode) {
    if (node.isDir || batchMode.value) {
      resetSeriesProfile()
      return
    }
    const result = await loadSeriesProfile(node.rootId || activeRootId.value, node.path)
    if (!result) return
    applySeriesAutofill(result.profile)
  }

  function openSeriesMemoryDialog() {
    if (!selectedFile.value || isSubtitleFile.value) return
    seriesForm.title = seriesProfile.value?.title || seriesInferredTitle.value || options.value.contentTitle || ''
    seriesForm.background = seriesProfile.value?.background || options.value.contentBackground || ''
    seriesForm.summary = seriesProfile.value?.summary || ''
    const glossary = seriesProfile.value?.glossary || {}
    seriesGlossaryRows.value = Object.entries(glossary).map(([key, value]) => ({ key, value: String(value) }))
    seriesMemoryOpen.value = true
  }

  function addSeriesGlossaryRow() {
    seriesGlossaryRows.value.push({ key: '', value: '' })
  }

  function removeSeriesGlossaryRow(index: number) {
    seriesGlossaryRows.value.splice(index, 1)
  }

  async function saveSeriesMemory() {
    const file = selectedFile.value
    if (!file || isSubtitleFile.value) return
    const glossary: Record<string, string> = {}
    for (const row of seriesGlossaryRows.value) {
      const key = row.key.trim()
      if (key) glossary[key] = row.value
    }
    const rootId = file.rootId || activeRootId.value
    seriesSaving.value = true
    try {
      const next = await saveSeriesProfile({
        rootId,
        filePath: file.path,
        title: seriesForm.title.trim(),
        background: seriesForm.background.trim(),
        summary: seriesForm.summary.trim(),
        glossary
      })
      if (next && selectedFile.value?.path === file.path) applySeriesAutofill(next)
      seriesMemoryOpen.value = false
      toast.add({ title: toastText.success, description: '系列记忆已保存', color: 'success' })
    } catch (e: any) {
      toast.add({ title: toastText.error, description: e?.data?.message || e?.message || '无法保存系列记忆', color: 'error' })
    } finally {
      seriesSaving.value = false
    }
  }

  return {
    seriesProfile,
    seriesInferredTitle,
    seriesProfileLoading,
    seriesMemoryOpen,
    seriesSaving,
    seriesForm,
    seriesGlossaryRows,
    seriesAutofillSuppressed,
    metadataSearchOpen,
    metadataSearchQuery,
    metadataSearching,
    metadataClearing,
    showSeriesMemory,
    resetSeriesProfile,
    resetSeriesMemory,
    loadSeriesMemory,
    applySeriesAutofill,
    openMetadataSearch,
    searchMetadata,
    clearMetadataFields,
    openSeriesMemoryDialog,
    addSeriesGlossaryRow,
    removeSeriesGlossaryRow,
    saveSeriesMemory
  }
}
