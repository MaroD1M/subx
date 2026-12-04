import type { BatchFileEntry, BatchFileOverride, FileNode, TrackPolicy } from '../types'
import { fileSelectionKey } from './fileBrowserSelection'
import { naturalCompare } from './naturalSort'

export interface BatchRetryPolicy {
  maxAttempts: number
  backoff?: 'fixed' | 'exponential'
  baseSeconds?: number
  maxSeconds?: number
  retryOn?: string[]
}

export interface BatchPolicyInput {
  name: string
  priority: number | string
  scheduledAt: string
  retryPreset: string
  dedupeEpisodes: boolean
  subtitleLanguage?: string
  audioLanguage?: string
  preferDefault?: boolean
  allowForcedSubtitle?: boolean
  fallbackToAsr?: boolean
}

export interface BatchTaskPayload {
  files: BatchFileEntry[]
  batch: {
    name?: string
    priority: number
    scheduledAt?: string
    retryPolicy: BatchRetryPolicy
  }
  dedupeEpisodes: boolean
  trackPolicy: TrackPolicy
  [key: string]: unknown
}

export function collectSelectedFiles(
  selectedKeys: Iterable<string>,
  selectedMeta: ReadonlyMap<string, FileNode>
): FileNode[] {
  const found: FileNode[] = []
  for (const key of selectedKeys) {
    const meta = selectedMeta.get(key)
    if (meta) found.push(meta)
  }
  return found.sort((a, b) => naturalCompare(a.path, b.path))
}

export function buildBatchFileEntry(
  node: FileNode,
  override: BatchFileOverride | undefined,
  fallbackRootId?: string
): BatchFileEntry {
  return {
    path: node.path,
    rootId: node.rootId || fallbackRootId,
    ...(override || {})
  }
}

export function buildBatchFileEntries(
  files: FileNode[],
  overrides: Record<string, BatchFileOverride> | undefined,
  fallbackRootId?: string
): BatchFileEntry[] {
  return files.map(node => buildBatchFileEntry(
    node,
    overrides?.[fileSelectionKey(node, fallbackRootId)],
    fallbackRootId
  ))
}

export function batchRetryPolicyForPreset(preset: string): BatchRetryPolicy {
  switch (preset) {
    case 'quick':
      return { maxAttempts: 2, backoff: 'exponential', baseSeconds: 15, maxSeconds: 60 }
    case 'persistent':
      return { maxAttempts: 5, backoff: 'exponential', baseSeconds: 30, maxSeconds: 600 }
    case 'off':
      return { maxAttempts: 1, retryOn: [] }
    default:
      return { maxAttempts: 3, backoff: 'exponential', baseSeconds: 30, maxSeconds: 600 }
  }
}

export function buildBatchTrackPolicy(policy: BatchPolicyInput): TrackPolicy {
  return {
    subtitleLanguage: policy.subtitleLanguage === 'auto' ? undefined : policy.subtitleLanguage,
    audioLanguage: policy.audioLanguage === 'auto' ? undefined : policy.audioLanguage,
    preferDefault: policy.preferDefault,
    allowForcedSubtitle: policy.allowForcedSubtitle,
    fallbackToAsr: policy.fallbackToAsr
  }
}

export function pickBatchTaskOptions(options: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(options).filter(([key]) => !['contentTitle', 'contentBackground', 'customInstructions'].includes(key))
  )
}

export function buildBatchTaskPayload(input: {
  files: FileNode[]
  overrides?: Record<string, BatchFileOverride>
  fallbackRootId?: string
  batchPolicy: BatchPolicyInput
  options?: Record<string, unknown>
}): BatchTaskPayload {
  const policy = input.batchPolicy
  return {
    files: buildBatchFileEntries(input.files, input.overrides, input.fallbackRootId),
    batch: {
      name: policy.name.trim() || undefined,
      priority: Number(policy.priority) || 0,
      scheduledAt: policy.scheduledAt ? new Date(policy.scheduledAt).toISOString() : undefined,
      retryPolicy: batchRetryPolicyForPreset(policy.retryPreset)
    },
    dedupeEpisodes: policy.dedupeEpisodes,
    trackPolicy: buildBatchTrackPolicy(policy),
    ...pickBatchTaskOptions(input.options || {})
  }
}
