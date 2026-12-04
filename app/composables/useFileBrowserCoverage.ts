import type { FileNode } from '~~/types'
import { coverageStatusIcon, coverageStatusIconClass, coverageStatusLabel } from '~~/shared/coverageStatus'

type CoverageStatus = 'missing' | 'audio' | 'done' | 'ignored' | 'review' | 'failed'

export function useFileBrowserCoverage() {
  const coverageIndex = ref<any>(null)

  async function loadCoverageIndex(rootId: string, targetLanguage: string, fetcher: any) {
    if (!rootId) {
      coverageIndex.value = null
      return
    }
    try {
      coverageIndex.value = await fetcher('/api/library/coverage/status', {
        query: { rootId, targetLanguage }
      })
    } catch {
      coverageIndex.value = null
    }
  }

  function applyCoverageToNodes(nodes: FileNode[]): FileNode[] {
    const index = coverageIndex.value
    if (!index?.hasCache || !Array.isArray(nodes)) return nodes
    return nodes.map((node) => {
      const coverage = node.isDir ? index.folders?.[node.path] : index.entries?.[node.path]
      const next: FileNode = coverage ? { ...node, coverage } : { ...node }
      if (next.children?.length) next.children = applyCoverageToNodes(next.children)
      return next
    })
  }

  function getCoverageLegend(targetLanguage: string) {
    if (!coverageIndex.value?.hasCache) return []
    return (['missing', 'audio', 'done', 'ignored', 'review', 'failed'] as CoverageStatus[]).map(status => ({
      status,
      label: coverageStatusLabel(status, targetLanguage),
      icon: coverageStatusIcon(status),
      iconClass: coverageStatusIconClass(status)
    }))
  }

  return {
    coverageIndex,
    loadCoverageIndex,
    applyCoverageToNodes,
    getCoverageLegend
  }
}
