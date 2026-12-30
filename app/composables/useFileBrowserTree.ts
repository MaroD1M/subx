import { computed, onMounted, ref, watch, type Ref } from 'vue'
import type { FileNode } from '~~/types'
import {
  buildNodeKey,
  findNodeByPath,
  getAncestorKeys,
  updateNodeTree
} from '~~/shared/fileBrowserSelection'

interface CoverageHelpers {
  loadCoverageIndex: (rootId: string, targetLanguage: string, fetcher: typeof $fetch) => Promise<any>
  applyCoverageToNodes: (nodes: FileNode[]) => FileNode[]
  getCoverageLegend: (targetLanguage: string) => any[]
}

interface UseFileBrowserTreeOptions {
  appConfig: Ref<any>
  activeRootId: Ref<string>
  debouncedSearchQuery: Ref<string>
  selectedNode: Ref<FileNode | null>
  requestFetch: typeof $fetch
  toast: { add: (options: any) => void }
  coverage: CoverageHelpers
  resetBeforeRootChange?: () => void
  resetBeforeRefresh?: () => void
}

const TREE_STATE_STORAGE_KEY = 'subx:file-browser-tree-state'

export function useFileBrowserTree(options: UseFileBrowserTreeOptions) {
  const {
    appConfig,
    activeRootId,
    debouncedSearchQuery,
    selectedNode,
    requestFetch,
    toast,
    coverage,
    resetBeforeRootChange,
    resetBeforeRefresh
  } = options

  const files = ref<FileNode[]>([])
  const loadingFiles = ref(false)
  const filesError = ref<any>(null)
  const expandedTreeState = ref<Record<string, string[]>>({})

  const targetLanguage = () => String(appConfig.value?.targetLanguage || 'zh-CN')

  const rootItems = computed(() => {
    const configured = Array.isArray(appConfig.value?.mediaRoots) ? [...appConfig.value.mediaRoots].filter((root: any) => root.enabled !== false && root.name && root.path).sort((a: any, b: any) => {
      if (a.isDefault === b.isDefault) return (a.order || 0) - (b.order || 0)
      return a.isDefault ? -1 : 1
    }) : []
    if (configured.length) {
      return configured.map((root: any) => ({ label: root.name, value: root.id }))
    }
    return [{ label: '默认媒体库', value: 'default' }]
  })

  const activeRoot = computed(() => rootItems.value.find((item: any) => item.value === activeRootId.value))
  const activeRootName = computed(() => activeRoot.value?.label || '默认媒体库')
  const activeRootPath = computed(() => {
    const configured = Array.isArray(appConfig.value?.mediaRoots) ? appConfig.value.mediaRoots : []
    return configured.find((root: any) => root.id === activeRootId.value)?.path || '/media'
  })

  function filterNodes(nodes: FileNode[], keyword: string): FileNode[] {
    if (!keyword) return nodes
    const normalized = keyword.trim().toLowerCase()
    if (!normalized) return nodes

    return nodes
      .map((node) => {
        const children = Array.isArray(node.children) ? filterNodes(node.children, normalized) : []
        const haystack = `${node.name || ''} ${node.path || ''}`.toLowerCase()
        const matched = haystack.includes(normalized)
        if (matched || children.length) {
          return {
            ...node,
            children: node.isDir ? children : node.children
          }
        }
        return null
      })
      .filter(Boolean) as FileNode[]
  }

  const displayNodes = computed<FileNode[]>(() => filterNodes(files.value || [], debouncedSearchQuery.value))

  const selectedNodeKey = computed(() => {
    if (!selectedNode.value) return ''
    return `${selectedNode.value.rootId || 'default'}:${selectedNode.value.path}`
  })

  const activeTreeKey = computed(() => {
    if (selectedNodeKey.value) return selectedNodeKey.value
    const first = displayNodes.value?.[0]
    return first ? `${first.rootId || activeRootId.value || 'default'}:${first.path || ''}` : ''
  })

  const expandedNodeKeys = computed(() => expandedTreeState.value[activeRootId.value || 'default'] || [])
  const rootAccessMessage = computed(() => filesError.value?.data?.message || '')
  const isRootUnavailable = computed(() => !!filesError.value)
  const coverageLegend = computed(() => coverage.getCoverageLegend(targetLanguage()))

  function persistExpandedTreeState() {
    if (!import.meta.client) return
    localStorage.setItem(TREE_STATE_STORAGE_KEY, JSON.stringify(expandedTreeState.value))
  }

  function setExpandedKeys(rootId: string, keys: string[]) {
    expandedTreeState.value = {
      ...expandedTreeState.value,
      [rootId]: Array.from(new Set(keys))
    }
    persistExpandedTreeState()
  }

  function ensureExpandedForNode(node: FileNode) {
    const rootId = node.rootId || activeRootId.value || 'default'
    const keys = [...expandedNodeKeys.value, ...getAncestorKeys(node, activeRootId.value)]
    setExpandedKeys(rootId, keys)
  }

  async function toggleDirectory(node: FileNode) {
    if (!node.isDir) return
    const rootId = node.rootId || activeRootId.value || 'default'
    const key = buildNodeKey(node.path, rootId)
    const current = expandedTreeState.value[rootId] || []
    const isOpen = current.includes(key)

    if (isOpen) {
      setExpandedKeys(rootId, current.filter(item => item !== key))
      return
    }

    setExpandedKeys(rootId, [...current, key])
    await loadDirectoryChildren(node)
  }

  function collapseAllDirectories() {
    const rootId = activeRootId.value || 'default'
    setExpandedKeys(rootId, [])
  }

  let rootLoadSeq = 0

  async function loadRootNodes() {
    const rootId = activeRootId.value
    if (!rootId) return
    const seq = ++rootLoadSeq
    loadingFiles.value = true
    filesError.value = null
    try {
      const [, nodes] = await Promise.all([
        coverage.loadCoverageIndex(rootId, targetLanguage(), requestFetch),
        requestFetch('/api/files', { query: { rootId } })
      ])
      if (seq !== rootLoadSeq || rootId !== activeRootId.value) return
      files.value = coverage.applyCoverageToNodes(nodes as FileNode[])
      await restoreExpandedDirectories(rootId)
    } catch (e: any) {
      if (seq !== rootLoadSeq) return
      filesError.value = e
      files.value = []
    } finally {
      if (seq === rootLoadSeq) loadingFiles.value = false
    }
  }

  async function loadDirectoryChildren(node: FileNode) {
    if (!node.isDir || node.loaded) return
    const rootId = node.rootId || activeRootId.value
    const seq = rootLoadSeq
    try {
      const children = await requestFetch('/api/files', { query: { rootId, path: node.path } })
      if (seq !== rootLoadSeq || rootId !== activeRootId.value) return
      const decorated = coverage.applyCoverageToNodes(children as FileNode[])
      files.value = updateNodeTree(files.value, node.path, current => ({ ...current, children: decorated, loaded: true, hasChildren: decorated.length > 0 }))
    } catch (e: any) {
      if (seq !== rootLoadSeq) return
      toast.add({ title: '加载失败', description: e?.data?.message || '无法加载目录内容', color: 'error' })
    }
  }

  async function restoreExpandedDirectories(rootId = activeRootId.value) {
    if (!rootId || !files.value.length) return
    const prefix = rootId + ':'
    const expandedPaths = (expandedTreeState.value[rootId] || [])
      .filter(key => key.startsWith(prefix))
      .map(key => key.slice(prefix.length))
      .filter(Boolean)
      .sort((a, b) => a.split('/').length - b.split('/').length)

    const byDepth = new Map<number, string[]>()
    for (const dirPath of expandedPaths) {
      const depth = dirPath.split('/').length
      const list = byDepth.get(depth) || []
      list.push(dirPath)
      byDepth.set(depth, list)
    }

    for (const depth of Array.from(byDepth.keys()).sort((a, b) => a - b)) {
      const batch = (byDepth.get(depth) || [])
        .map(dirPath => findNodeByPath(files.value, dirPath))
        .filter((node): node is FileNode => Boolean(node?.isDir && !node.loaded && node.hasChildren !== false))
      await Promise.all(batch.map(node => loadDirectoryChildren(node)))
    }
  }

  async function handleRootChange() {
    resetBeforeRootChange?.()
    await loadRootNodes()
  }

  async function refreshFiles() {
    resetBeforeRefresh?.()
    await loadRootNodes()
    if (filesError.value) return
    toast.add({ title: '已刷新', description: '文件列表已刷新', color: 'success' })
  }

  let rootWatchInitialized = false
  watch(rootItems, async (items) => {
    if (!items.length) return
    const nextRootId = items.find((item: any) => item.value === activeRootId.value)?.value || items[0]!.value
    const changed = nextRootId !== activeRootId.value
    if (changed) {
      if (rootWatchInitialized) resetBeforeRootChange?.()
      activeRootId.value = nextRootId
    }
    rootWatchInitialized = true
    if (changed || (!files.value.length && activeRootId.value)) {
      await loadRootNodes()
    }
  }, { immediate: true })

  watch(filesError, (err: any) => {
    if (!err) return
    toast.add({ title: '加载失败', description: err.data?.message || '请检查媒体目录挂载和权限', color: 'error' })
  })

  onMounted(async () => {
    if (!import.meta.client) return
    try {
      const raw = localStorage.getItem(TREE_STATE_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        expandedTreeState.value = Object.fromEntries(
          Object.entries(parsed).map(([rootId, keys]) => [rootId, Array.isArray(keys) ? keys.filter(item => typeof item === 'string') : []])
        )
      }
    } catch {
      return
    }
    if (activeRootId.value && files.value.length) {
      await restoreExpandedDirectories(activeRootId.value)
    }
  })

  return {
    files,
    loadingFiles,
    filesError,
    rootItems,
    activeRoot,
    activeRootName,
    activeRootPath,
    displayNodes,
    selectedNodeKey,
    activeTreeKey,
    expandedNodeKeys,
    rootAccessMessage,
    isRootUnavailable,
    coverageLegend,
    filterNodes,
    setExpandedKeys,
    ensureExpandedForNode,
    toggleDirectory,
    collapseAllDirectories,
    loadRootNodes,
    loadDirectoryChildren,
    restoreExpandedDirectories,
    handleRootChange,
    refreshFiles
  }
}
