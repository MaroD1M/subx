import type { ComputedRef, Ref } from 'vue'
import type { BatchFileOverride, FileNode } from '~~/types'

interface FileBrowserFileOperationsDeps {
  activeRootId: Ref<string>
  selectedNode: Ref<FileNode | null>
  selectedFileKeys: Ref<Set<string>>
  selectedFileMeta: Ref<Map<string, FileNode>>
  selectedFileCount: ComputedRef<number>
  batchMode: Ref<boolean>
  fileOverrides: Ref<Record<string, BatchFileOverride>>
  trackProbeCache: Ref<Record<string, { tracks: any[], audioTracks: any[] }>>
  fileSelectionKey: (node: FileNode) => string
  loadRootNodes: () => Promise<void> | void
  resetSelectedAfterRemoval: () => void
  toast: { add: (options: any) => void }
  toastText: { success: string, error: string }
}

export function useFileBrowserFileOperations(deps: FileBrowserFileOperationsDeps) {
  const {
    activeRootId,
    selectedNode,
    selectedFileKeys,
    selectedFileMeta,
    selectedFileCount,
    batchMode,
    fileOverrides,
    trackProbeCache,
    fileSelectionKey,
    loadRootNodes,
    resetSelectedAfterRemoval,
    toast,
    toastText
  } = deps

  const folderDialogOpen = ref(false)
  const folderDialogMode = ref<'create' | 'rename'>('create')
  const folderDialogValue = ref('')
  const folderDialogLoading = ref(false)
  const deleteDialogOpen = ref(false)
  const deleteDialogLoading = ref(false)
  const deleteMode = ref<'single' | 'bulk'>('single')

  const selectedDeleteNodes = computed(() => Array.from(selectedFileMeta.value.values()))
  const deleteLabel = computed(() => batchMode.value && selectedFileCount.value ? `删除选中 (${selectedFileCount.value})` : '删除')
  const deleteTargetLabel = computed(() => deleteMode.value === 'bulk' ? `选中的 ${selectedFileCount.value} 个文件` : (selectedNode.value?.name || '-'))
  const bulkDeletePreview = computed(() => {
    const names = selectedDeleteNodes.value.slice(0, 3).map(node => node.name).filter(Boolean)
    return names.length ? `${names.join('、')}${selectedFileCount.value > 3 ? ' 等' : ''}` : ''
  })

  function createFolder() {
    folderDialogMode.value = 'create'
    folderDialogValue.value = ''
    folderDialogOpen.value = true
  }

  function renameNode() {
    if (!selectedNode.value || !selectedNode.value.path) return
    folderDialogMode.value = 'rename'
    folderDialogValue.value = selectedNode.value.name || ''
    folderDialogOpen.value = true
  }

  function deleteNode() {
    if (batchMode.value && selectedFileCount.value > 0) {
      deleteMode.value = 'bulk'
      deleteDialogOpen.value = true
      return
    }
    if (!selectedNode.value || !selectedNode.value.path) return
    deleteMode.value = 'single'
    deleteDialogOpen.value = true
  }

  function closeFolderDialog(force = false) {
    if (folderDialogLoading.value && !force) return
    folderDialogOpen.value = false
    folderDialogValue.value = ''
  }

  async function submitFolderDialog() {
    const value = folderDialogValue.value.trim()
    if (!value) {
      toast.add({ title: toastText.error, description: folderDialogMode.value === 'create' ? '请输入文件夹名称' : '请输入新名称', color: 'error' })
      return
    }

    folderDialogLoading.value = true
    try {
      if (folderDialogMode.value === 'create') {
        const rootId = selectedNode.value?.rootId || activeRootId.value
        const parentPath = selectedNode.value?.isDir ? selectedNode.value.path : selectedNode.value?.path?.split('/').slice(0, -1).join('/') || ''
        await $fetch('/api/files/create-folder', { method: 'POST', body: { parentPath, name: value, rootId } })
        toast.add({ title: toastText.success, description: '文件夹已创建', color: 'success' })
      } else {
        if (!selectedNode.value?.path) return
        if (value === selectedNode.value.name) {
          closeFolderDialog(true)
          return
        }
        await $fetch('/api/files/rename', { method: 'POST', body: { path: selectedNode.value.path, newName: value, rootId: selectedNode.value.rootId || activeRootId.value } })
        toast.add({ title: '重命名成功', description: '名称已更新', color: 'success' })
        resetSelectedAfterRemoval()
      }
      closeFolderDialog(true)
      await loadRootNodes()
    } catch (e: any) {
      toast.add({ title: toastText.error, description: e?.data?.message || (folderDialogMode.value === 'create' ? '无法创建文件夹' : '无法重命名'), color: 'error' })
    } finally {
      folderDialogLoading.value = false
    }
  }

  function removeDeletedSelections(deletedKeys: Set<string>) {
    for (const key of deletedKeys) {
      selectedFileKeys.value.delete(key)
      selectedFileMeta.value.delete(key)
    }
    if (Object.keys(fileOverrides.value).some(key => deletedKeys.has(key))) {
      const nextOverrides = { ...fileOverrides.value }
      for (const key of deletedKeys) delete nextOverrides[key]
      fileOverrides.value = nextOverrides
    }
    if (Object.keys(trackProbeCache.value).some(key => deletedKeys.has(key))) {
      const nextCache = { ...trackProbeCache.value }
      for (const key of deletedKeys) delete nextCache[key]
      trackProbeCache.value = nextCache
    }
  }

  async function confirmBulkDelete() {
    const nodes = selectedDeleteNodes.value
    if (!nodes.length) return
    deleteDialogLoading.value = true
    try {
      const results = await Promise.allSettled(nodes.map(node => $fetch('/api/files/delete', {
        method: 'POST',
        body: { path: node.path, rootId: node.rootId || activeRootId.value }
      })))
      const deletedKeys = new Set<string>()
      const failed: string[] = []
      results.forEach((result, index) => {
        const node = nodes[index]!
        if (result.status === 'fulfilled') deletedKeys.add(fileSelectionKey(node))
        else failed.push(node.name || node.path)
      })
      removeDeletedSelections(deletedKeys)
      if (selectedNode.value && deletedKeys.has(fileSelectionKey(selectedNode.value))) {
        resetSelectedAfterRemoval()
      }
      deleteDialogOpen.value = false
      if (failed.length) {
        toast.add({
          title: `已删除 ${deletedKeys.size} 个，${failed.length} 个失败`,
          description: failed.slice(0, 3).join('、') + (failed.length > 3 ? ' 等' : ''),
          color: 'warning'
        })
      } else {
        toast.add({ title: '删除成功', description: `已删除 ${deletedKeys.size} 个文件`, color: 'success' })
      }
      await loadRootNodes()
    } catch (e: any) {
      toast.add({ title: toastText.error, description: e?.data?.message || e?.message || '无法删除所选文件', color: 'error' })
    } finally {
      deleteDialogLoading.value = false
    }
  }

  async function confirmDeleteNode() {
    if (deleteMode.value === 'bulk') {
      await confirmBulkDelete()
      return
    }
    if (!selectedNode.value || !selectedNode.value.path) return
    deleteDialogLoading.value = true
    try {
      await $fetch('/api/files/delete', { method: 'POST', body: { path: selectedNode.value.path, rootId: selectedNode.value.rootId || activeRootId.value } })
      toast.add({ title: '删除成功', description: '所选内容已删除', color: 'success' })
      deleteDialogOpen.value = false
      resetSelectedAfterRemoval()
      await loadRootNodes()
    } catch (e: any) {
      toast.add({ title: toastText.error, description: e?.data?.message || '无法删除目标', color: 'error' })
    } finally {
      deleteDialogLoading.value = false
    }
  }

  return {
    folderDialogOpen,
    folderDialogMode,
    folderDialogValue,
    folderDialogLoading,
    deleteDialogOpen,
    deleteDialogLoading,
    deleteMode,
    selectedDeleteNodes,
    deleteLabel,
    deleteTargetLabel,
    bulkDeletePreview,
    createFolder,
    renameNode,
    deleteNode,
    closeFolderDialog,
    submitFolderDialog,
    removeDeletedSelections,
    confirmBulkDelete,
    confirmDeleteNode
  }
}
