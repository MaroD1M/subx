import type { FileNode } from '../types'
import { naturalCompare } from './naturalSort'

export const BATCH_VIDEO_EXTENSIONS = ['.mkv', '.mp4', '.avi', '.webm', '.ts', '.m2ts', '.mts', '.mov'] as const

const DEFAULT_ROOT_ID = 'default'

export function resolveRootId(rootId?: string | null, fallbackRootId?: string | null): string {
  return rootId || fallbackRootId || DEFAULT_ROOT_ID
}

export function buildNodeKey(path: string, rootId?: string | null): string {
  return `${rootId || DEFAULT_ROOT_ID}:${path}`
}

export function fileSelectionKey(node: FileNode, fallbackRootId?: string | null): string {
  return buildNodeKey(node.path, resolveRootId(node.rootId, fallbackRootId))
}

export function groupKeyForFile(node: FileNode, fallbackRootId?: string | null): string {
  const rootId = resolveRootId(node.rootId, fallbackRootId)
  const dir = node.path.includes('/') ? node.path.slice(0, node.path.lastIndexOf('/')) : ''
  return `${rootId}:${dir}`
}

export function groupLabelForFile(node: FileNode, rootLabel: string): string {
  const dir = node.path.includes('/') ? node.path.slice(0, node.path.lastIndexOf('/')) : ''
  return dir || `${rootLabel} / 根目录`
}

export function isVideoSelectionKey(key: string): boolean {
  const separator = key.indexOf(':')
  const path = (separator >= 0 ? key.slice(separator + 1) : key).toLowerCase()
  return BATCH_VIDEO_EXTENSIONS.some(extension => path.endsWith(extension))
}

export function getAncestorKeys(node: FileNode, fallbackRootId?: string | null): string[] {
  if (!node.path) return []
  const rootId = resolveRootId(node.rootId, fallbackRootId)
  const segments = node.path.split('/').filter(Boolean)
  const ancestorCount = node.isDir ? segments.length : Math.max(segments.length - 1, 0)
  const keys: string[] = []

  for (let index = 0; index < ancestorCount; index += 1) {
    keys.push(buildNodeKey(segments.slice(0, index + 1).join('/'), rootId))
  }

  return keys
}

export function updateNodeTree(nodes: FileNode[], targetPath: string, updater: (node: FileNode) => FileNode): FileNode[] {
  return nodes.map((node) => {
    if (node.path === targetPath) return updater(node)
    if (node.children?.length) {
      return { ...node, children: updateNodeTree(node.children, targetPath, updater) }
    }
    return node
  })
}

export function findNodeByPath(nodes: FileNode[], targetPath: string): FileNode | null {
  for (const node of nodes) {
    if (node.path === targetPath) return node
    if (node.children?.length) {
      const matched = findNodeByPath(node.children, targetPath)
      if (matched) return matched
    }
  }
  return null
}

export function computeSelectedFolderVideoCounts(keys: Iterable<string>): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const key of keys) {
    if (!isVideoSelectionKey(key)) continue
    const separator = key.indexOf(':')
    const rootId = separator >= 0 ? key.slice(0, separator) : DEFAULT_ROOT_ID
    const path = separator >= 0 ? key.slice(separator + 1) : key
    const segments = path.split('/').filter(Boolean)
    for (let index = 1; index < segments.length; index += 1) {
      const dirKey = buildNodeKey(segments.slice(0, index).join('/'), rootId)
      counts[dirKey] = (counts[dirKey] || 0) + 1
    }
  }
  return counts
}

export function countLoadedBatchVideos(node: FileNode): number {
  if (!node.isDir) {
    const name = String(node.name || '').toLowerCase()
    return BATCH_VIDEO_EXTENSIONS.some(extension => name.endsWith(extension)) ? 1 : 0
  }
  if (!node.loaded) return 0
  return (node.children || []).reduce((total, child) => total + countLoadedBatchVideos(child), 0)
}

export function treeFullyLoadedBatch(node: FileNode): boolean {
  if (!node.isDir) return true
  if (!node.loaded) return false
  return (node.children || []).every(child => !child.isDir || treeFullyLoadedBatch(child))
}

export function folderSelectionTotal(
  node: FileNode,
  totals: Record<string, number>,
  fallbackRootId?: string | null
): number | null {
  const rootId = resolveRootId(node.rootId, fallbackRootId)
  const scanned = totals[buildNodeKey(node.path, rootId)]
  if (typeof scanned === 'number') return scanned
  return treeFullyLoadedBatch(node) ? countLoadedBatchVideos(node) : null
}

export function computeFolderTotalsFromScan(
  node: FileNode,
  files: Array<{ path?: string }>,
  fallbackRootId?: string | null
): Record<string, number> {
  const rootId = resolveRootId(node.rootId, fallbackRootId)
  const basePath = node.path || ''
  const baseKey = buildNodeKey(basePath, rootId)
  const counts: Record<string, number> = { [baseKey]: 0 }
  for (const file of files) {
    const prefix = basePath ? `${basePath}/` : ''
    const filePath = String(file.path || '')
    const relativePath = filePath.startsWith(prefix) ? filePath.slice(prefix.length) : filePath
    const segments = relativePath.split('/').filter(Boolean)
    counts[baseKey] = (counts[baseKey] || 0) + 1
    let current = basePath
    for (const segment of segments.slice(0, -1)) {
      current = current ? `${current}/${segment}` : segment
      const key = buildNodeKey(current, rootId)
      counts[key] = (counts[key] || 0) + 1
    }
  }
  return counts
}

export interface SelectedFileGroup {
  key: string
  label: string
  files: FileNode[]
}

export function groupSelectedFiles(
  files: FileNode[],
  options: { fallbackRootId?: string | null, rootLabel: string }
): SelectedFileGroup[] {
  const groups = new Map<string, SelectedFileGroup>()
  for (const file of files) {
    const key = groupKeyForFile(file, options.fallbackRootId)
    if (!groups.has(key)) groups.set(key, { key, label: groupLabelForFile(file, options.rootLabel), files: [] })
    groups.get(key)!.files.push(file)
  }
  return Array.from(groups.values()).sort((a, b) => naturalCompare(a.label, b.label))
}
