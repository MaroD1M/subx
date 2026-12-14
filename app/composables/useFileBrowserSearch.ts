import type { Ref } from 'vue'
import { useDebouncedRef } from './useDebouncedRef'

export function useFileBrowserSearch(
  activeRootId: Ref<string>,
  applyCoverage: (nodes: any[]) => any[]
) {
  const searchQuery = ref('')
  const debouncedSearchQuery = useDebouncedRef(searchQuery, 200)
  const serverSearchKeyword = useDebouncedRef(searchQuery, 250)
  const serverSearchResults = ref<any[]>([])
  const serverSearchLoading = ref(false)
  const serverSearchError = ref('')
  const serverSearchTruncated = ref(false)
  let serverSearchRequestId = 0
  let serverSearchController: AbortController | null = null

  function isAbortError(error: any) {
    return error?.name === 'AbortError' || error?.cause?.name === 'AbortError'
  }

  function abortServerSearch() {
    const controller = serverSearchController
    serverSearchController = null
    if (controller && !controller.signal.aborted) controller.abort()
  }

  const serverSearchActive = computed(() => searchQuery.value.trim().length >= 2)

  watch(searchQuery, (value) => {
    abortServerSearch()
    serverSearchRequestId += 1
    const keyword = value.trim()
    if (keyword.length < 2) {
      serverSearchResults.value = []
      serverSearchError.value = ''
      serverSearchTruncated.value = false
      serverSearchLoading.value = false
      return
    }
    serverSearchLoading.value = true
    serverSearchError.value = ''
  })

  watch(serverSearchKeyword, (value) => {
    const keyword = value.trim()
    if (keyword.length >= 2) void runServerSearch(keyword)
  })

  async function runServerSearch(keyword: string) {
    abortServerSearch()
    const controller = new AbortController()
    serverSearchController = controller
    const requestId = ++serverSearchRequestId
    serverSearchLoading.value = true
    serverSearchError.value = ''
    try {
      const result = await $fetch<any>('/api/files/search', {
        query: { rootId: activeRootId.value, q: keyword, limit: 200 },
        signal: controller.signal
      })
      if (controller.signal.aborted || requestId !== serverSearchRequestId) return
      serverSearchResults.value = applyCoverage(Array.isArray(result.files) ? result.files : [])
      serverSearchTruncated.value = !!result.truncated
    } catch (e: any) {
      if (controller.signal.aborted || isAbortError(e) || requestId !== serverSearchRequestId) return
      serverSearchResults.value = []
      serverSearchError.value = e?.data?.message || e?.message || '搜索失败'
    } finally {
      if (serverSearchController === controller) serverSearchController = null
      if (requestId === serverSearchRequestId) serverSearchLoading.value = false
    }
  }

  function resetSearch() {
    searchQuery.value = ''
    abortServerSearch()
    serverSearchRequestId += 1
    serverSearchResults.value = []
    serverSearchError.value = ''
    serverSearchTruncated.value = false
    serverSearchLoading.value = false
  }

  onBeforeUnmount(abortServerSearch)

  return {
    searchQuery,
    debouncedSearchQuery,
    serverSearchResults,
    serverSearchLoading,
    serverSearchError,
    serverSearchTruncated,
    serverSearchActive,
    abortServerSearch,
    resetSearch
  }
}
