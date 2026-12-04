export interface ReviewAbForm {
  source: string
  model: string
  label: string
}

export interface RetranslateRequestSummary {
  requestedIds: string[]
  requestedCount: number
  acceptedCount: number
  merged: boolean
}

export interface RetranslateJobSummary extends RetranslateRequestSummary {
  resultEntries: any[]
  affectedIds: string[]
  processed: number
  missingCount: number
  failedCount: number
}

function uniqueSubtitleIds(ids: Array<string | number>): string[] {
  return Array.from(new Set(ids.map(id => String(id))))
}

export function summarizeRetranslateRequest(job: any, requestedIds: Array<string | number>): RetranslateRequestSummary {
  const ids = uniqueSubtitleIds(requestedIds)
  const acceptedCount = Number(job?.total || 0) || ids.length
  return {
    requestedIds: ids,
    requestedCount: ids.length,
    acceptedCount,
    merged: acceptedCount !== ids.length
  }
}

export function summarizeRetranslateJob(job: any, requestedIds: Array<string | number>): RetranslateJobSummary {
  const request = summarizeRetranslateRequest(job, requestedIds)
  const resultEntries = Array.isArray(job?.result?.entries) ? job.result.entries : []
  const affectedIdSet = new Set(request.requestedIds.filter(Boolean))
  for (const entry of resultEntries) {
    const id = String(entry?.subtitleId || '')
    if (id) affectedIdSet.add(id)
  }
  const processed = Number(job?.result?.updated || 0) || resultEntries.filter((entry: any) => !entry?.failed).length
  return {
    ...request,
    resultEntries,
    affectedIds: Array.from(affectedIdSet),
    processed,
    missingCount: Array.isArray(job?.result?.missing) ? job.result.missing.length : 0,
    failedCount: Array.isArray(job?.result?.failed) ? job.result.failed.length : 0
  }
}

export function normalizeRetranslateJobs(jobs: any[]) {
  const retranslateJobs = (Array.isArray(jobs) ? jobs : [])
    .filter(job => String(job.kind || 'retranslate') === 'retranslate')
  return {
    retranslateJobs,
    active: retranslateJobs
      .filter(job => ['queued', 'running'].includes(String(job.status)))
      .sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt))),
    failed: retranslateJobs.find(job => String(job.status) === 'error')
  }
}

export function normalizeVersionsResponse(response: any): any[] {
  return response?.versions || []
}

export function resolveVersionTarget(target: string | number | null | undefined): 'current' | number | null {
  if (target === null || target === '') return null
  if (target === 'current') return 'current'
  const id = Number(target)
  if (!Number.isInteger(id) || id <= 0) return null
  return id
}

export function extractVersionEntries(response: any): any[] {
  return response?.version?.entries || []
}

export function buildAbRequestBody(form: ReviewAbForm) {
  return {
    source: form.source,
    model: form.model.trim() || undefined,
    label: form.label.trim() || undefined
  }
}
