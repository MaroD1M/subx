import type { Ref } from 'vue'

export function useFileBrowserSearch(
  activeRootId: Ref<string>,
  applyCoverage: (nodes: any[]) => any[]
) {
  const searchQuery = ref('')
  const debouncedSearchQuery = ref('')
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null
  const serverSearchResults = ref<any[]>([])
  const serverSearchLoading = ref(false)
  const serverSearchError = ref('')
  const serverSearchTruncated = ref(false)
  let serverSearchTimer: ReturnType<typeof setTimeout> | null = null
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
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null
      debouncedSearchQuery.value = value
    }, 200)

    if (serverSearchTimer) clearTimeout(serverSearchTimer)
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
    serverSearchTimer = setTimeout(() => {
      serverSearchTimer = null
      void runServerSearch(keyword)
    }, 250)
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
    debouncedSearchQuery.value = ''
    abortServerSearch()
    serverSearchRequestId += 1
    serverSearchResults.value = []
    serverSearchError.value = ''
    serverSearchTruncated.value = false
    serverSearchLoading.value = false
  }

  onBeforeUnmount(() => {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
    if (serverSearchTimer) clearTimeout(serverSearchTimer)
    abortServerSearch()
  })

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
