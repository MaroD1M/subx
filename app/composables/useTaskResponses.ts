import { clientError } from '../utils/clientLog'

export function useTaskResponses(task: Ref<any>, taskId: string, toast?: any) {
  void toast

  const showResponses = ref(false)
  const responsesLoading = ref(false)
  const responsesRecords = ref<any[]>([])
  const responsesSummary = ref<any>(null)

  const responseDiagnosticsSummary = computed(() => {
    const diagnostics = responsesSummary.value?.diagnostics
    if (!diagnostics) return null
    const totalIssues = Number(diagnostics.emptyChunks || 0) + Number(diagnostics.refusalChunks || 0) + Number(diagnostics.filteredChunks || 0)
    const overviewParts = [
      `异常块 ${totalIssues} 个`,
      `缺条块 ${Number(diagnostics.missingIdChunks || 0)} 个`,
      `重试块 ${Number(diagnostics.retriedChunks || 0)} 个`,
      `回退块 ${Number(diagnostics.fallbackChunks || 0)} 个`
    ]
    return {
      ...diagnostics,
      totalIssues,
      overviewText: overviewParts.join(' · ')
    }
  })

  async function fetchResponses() {
    responsesLoading.value = true
    try {
      const data: any = await $fetch(`/api/tasks/${taskId}/responses`)
      responsesRecords.value = data.records || []
      responsesSummary.value = data.summary || null
    } catch (e) {
      clientError('Responses', 'Failed to fetch:', e)
    } finally {
      responsesLoading.value = false
    }
  }

  function resetResponses() {
    showResponses.value = false
    responsesLoading.value = false
    responsesRecords.value = []
    responsesSummary.value = null
  }

  watch(showResponses, (val) => {
    if (val && task.value.step === 'done') fetchResponses()
  })

  return {
    showResponses,
    responsesLoading,
    responsesRecords,
    responsesSummary,
    responseDiagnosticsSummary,
    fetchResponses,
    resetResponses
  }
}
