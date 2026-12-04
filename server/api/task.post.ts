import { apiError } from '../utils/apiError'
import { v4 as uuidv4 } from 'uuid'
import { TaskService, globalTaskQueue } from '../utils/task'
import { ConfigService } from '../utils/config'
import { parseBody, taskCreateSchema } from '../utils/validation'
import { dedupeBatchEntries } from '../utils/fileScan'
import { STYLE_PRESETS } from '~~/shared/stylePresets'
import { normalizeSubtitleStyle } from '~~/shared/subtitleStyles'
import { useDb } from '../utils/db'
import { findActiveTaskDuplicate, isActiveTaskStatus, serializeTrackPolicy } from '../utils/taskDedupe'
import { SeriesService, seriesKeyFromPath } from '../utils/series'
import { MetadataService } from '../utils/metadata'
import { CostService } from '../utils/cost'
import { TaskBatchService } from '../utils/taskBatches'
import { NotificationService } from '../utils/notifications'
import { logger } from '../utils/logger'
import type { BatchFileEntry, BatchFileOverride, TrackPolicy } from '~~/types'

type TaskSourceType = 'auto' | 'embedded' | 'external' | 'asr' | 'ocr'

interface ProcessFileOptions extends BatchFileOverride {
  path: string
  rootId?: string
  persistSeriesProfile?: boolean
  forceAsrRefresh?: boolean
  deferEnqueue?: boolean
}

function canonicalTrackPolicy(policy?: TrackPolicy): TrackPolicy | undefined {
  if (!policy) return undefined
  const normalized: Record<string, unknown> = {}
  for (const key of Object.keys(policy).sort()) {
    const value = (policy as Record<string, unknown>)[key]
    if (value !== undefined) normalized[key] = value
  }
  return Object.keys(normalized).length ? normalized as TrackPolicy : undefined
}

export default defineEventHandler(async (event) => {
  const body = await parseBody(event, taskCreateSchema)
  const { filePath, sourceType, trackIndex, trackPolicy, dedupeEpisodes, targetLanguage, outputMode, model, stylePreset, stylePrompt, contentTitle, contentBackground, customInstructions, subtitleFormat, subtitleStylePreset, subtitleStyle, bilingualLayout, files, rootId } = body

  const config = await ConfigService.getConfig()
  const budget = await CostService.checkBudget()
  if (!budget.allowed) {
    throw apiError(429, budget.message || '本月翻译预算已用完')
  }
  const batch = body.batch ? TaskBatchService.create(body.batch) : null
  const cleanupEmptyBatch = () => {
    if (!batch) return
    try {
      const row = useDb().prepare('SELECT COUNT(*) AS count FROM tasks WHERE batch_id = ?').get(batch.id) as { count?: number } | undefined
      if (Number(row?.count || 0) === 0) useDb().prepare('DELETE FROM task_batches WHERE id = ?').run(batch.id)
    } catch { /* best effort cleanup */ }
  }
  const batchOptions = batch ? {
    batchId: batch.id,
    priority: batch.priority,
    scheduledAt: batch.scheduledAt || null,
    retryPolicy: batch.retryPolicy
  } : {}
  try {
    const taskIds: string[] = []
    let reusedActive = 0
    const allStylePresets = [...STYLE_PRESETS, ...(Array.isArray(config.customStylePresets) ? config.customStylePresets : [])]

    const enqueueTask = async (taskId: string) => {
      try {
        await globalTaskQueue.add(taskId, {
          apiKey: config.apiKey,
          baseUrl: config.apiBaseUrl
        }, batchOptions)
      } catch (error: any) {
        await TaskService.updateStatus(taskId, 'error', 0, {
          error: '任务入队失败',
          stepMessage: '任务入队失败',
          log: `任务入队失败：${error?.message || error}`
        })
        throw apiError(500, '任务入队失败，请稍后重试')
      }
    }

    const enqueueTasks = async (taskIdsToEnqueue: string[]) => {
      if (!taskIdsToEnqueue.length) return
      try {
        await globalTaskQueue.addMany(taskIdsToEnqueue.map(taskId => ({
          taskId,
          openaiConfig: {
            apiKey: config.apiKey,
            baseUrl: config.apiBaseUrl
          },
          options: batchOptions
        })))
      } catch (error: any) {
        for (const taskId of taskIdsToEnqueue) {
          await TaskService.updateStatus(taskId, 'error', 0, {
            error: '任务入队失败',
            stepMessage: '任务入队失败',
            log: `任务入队失败：${error?.message || error}`
          })
        }
        throw apiError(500, '任务入队失败，请稍后重试')
      }
    }

    const processFile = async (options: ProcessFileOptions) => {
      const path = options.path
      const currentRootId = options.rootId ?? rootId
      const extension = path.split('.').pop()?.toLowerCase() || ''
      const isExternal = ['srt', 'vtt', 'ass', 'ssa'].includes(extension)
      const requestedSourceType = (isExternal ? 'external' : (options.sourceType || sourceType || 'auto')) as TaskSourceType
      const requestedTrackIndex = isExternal ? 0 : (options.trackIndex ?? trackIndex ?? 0)

      const requestedTarget = options.targetLanguage || targetLanguage || config.targetLanguage
      const requestedOutputMode = options.outputMode || outputMode || 'translated'
      const requestedFormat = options.subtitleFormat || subtitleFormat || config.subtitleFormat || 'srt'
      const requestedLayout = (options.bilingualLayout || bilingualLayout || config.bilingualLayout || 'translated_first') as 'translated_first' | 'original_first'
      const requestedStyle = normalizeSubtitleStyle(
        options.subtitleStyle
        || options.subtitleStylePreset
        || subtitleStyle
        || subtitleStylePreset
        || config.subtitleStyle
        || config.subtitleStylePreset,
        requestedOutputMode
      )
      const requestedStyleId = options.stylePreset || stylePreset || 'default'
      const requestedStylePrompt = options.stylePrompt || stylePrompt || allStylePresets.find(preset => preset.id === requestedStyleId)?.prompt || ''
      const requestedPolicy = options.trackPolicy
        ? { ...(trackPolicy || {}), ...options.trackPolicy }
        : trackPolicy
      const storedPolicy = canonicalTrackPolicy(requestedPolicy)
      const forceRetranslate = false

      const existingTaskId = findActiveTaskDuplicate(useDb(), {
        filePath: path,
        rootId: currentRootId,
        sourceType: requestedSourceType,
        trackIndex: requestedTrackIndex,
        trackPolicy: storedPolicy,
        model: model || config.defaultModel,
        stylePrompt: requestedStylePrompt,
        forceRetranslate,
        targetLanguage: requestedTarget,
        outputMode: requestedOutputMode,
        subtitleFormat: requestedFormat,
        subtitleStyleJson: requestedFormat === 'srt' ? '' : JSON.stringify(requestedStyle),
        bilingualLayout: requestedOutputMode === 'bilingual' ? requestedLayout : ''
      })
      if (existingTaskId) {
        return { taskId: existingTaskId, reused: true }
      }

      const taskId = uuidv4()
      const seriesKey = seriesKeyFromPath(path, currentRootId)
      let resolvedTitle = contentTitle || ''
      let resolvedBackground = contentBackground || ''
      let metadataFound = false
      if (!resolvedTitle && !resolvedBackground && config.metadataEnabled === true && config.metadataAutoSearchEnabled === true) {
        const metadata = await MetadataService.enrich(path, config)
        if (metadata) {
          resolvedTitle = metadata.title
          resolvedBackground = metadata.overview
          metadataFound = true
        }
      }
      await TaskService.createTask({
        taskId,
        filePath: path,
        rootId: currentRootId,
        seriesKey,
        sourceType: requestedSourceType,
        trackIndex: requestedTrackIndex,
        forceAsrRefresh: options.forceAsrRefresh === false ? false : true,
        model: model || config.defaultModel,
        targetLanguage: requestedTarget,
        outputMode: requestedOutputMode,
        stylePreset: requestedStyleId,
        stylePrompt: requestedStylePrompt,
        contentTitle: resolvedTitle,
        contentBackground: resolvedBackground,
        customInstructions: customInstructions || '',
        translationMode: config.translationMode || 'non_stream',
        subtitleFormat: requestedFormat as any,
        subtitleStylePreset: requestedStyle.presetId,
        subtitleStyle: requestedStyle,
        bilingualLayout: requestedLayout,
        trackPolicy: storedPolicy,
        forceRetranslate,
        batchId: batch?.id
      })

      if ((options.persistSeriesProfile || metadataFound) && (resolvedTitle || resolvedBackground)) {
        try {
          SeriesService.updateFromTask(currentRootId, path, taskId, resolvedTitle, resolvedBackground)
        } catch (error: any) {
          logger.warn({ err: { message: error?.message || String(error) }, taskId, path, rootId: currentRootId }, 'failed to persist series profile')
        }
      }

      if (!options.deferEnqueue) {
        await enqueueTask(taskId)
      }

      return { taskId, reused: false }
    }

    if (body.retryTaskId) {
      let oldTask: ReturnType<typeof TaskService.getTask>
      try {
        oldTask = TaskService.getTask(String(body.retryTaskId))
      } catch {
        throw apiError(404, '要重试的任务不存在')
      }
      if (isActiveTaskStatus(oldTask)) {
        throw apiError(409, '原任务仍在运行，无法重试；请先取消或等待完成')
      }
      const newTaskId = uuidv4()
      const reuseAsrCache = body.forceAsrRefresh !== true && Boolean(oldTask.asrCheckpointKey)
      const forceAsrRefresh = !reuseAsrCache
      await TaskService.createTask({
        taskId: newTaskId,
        filePath: oldTask.filePath,
        rootId: oldTask.rootId,
        seriesKey: oldTask.seriesKey || seriesKeyFromPath(oldTask.filePath, oldTask.rootId),
        sourceType: oldTask.sourceType as 'embedded' | 'external' | 'asr' | 'ocr',
        trackIndex: oldTask.trackIndex || 0,
        model: oldTask.model || config.defaultModel,
        asrCheckpointKey: reuseAsrCache ? oldTask.asrCheckpointKey : undefined,
        forceAsrRefresh,
        targetLanguage: oldTask.targetLanguage || config.targetLanguage,
        outputMode: oldTask.outputMode || 'translated',
        stylePreset: oldTask.stylePreset || 'default',
        stylePrompt: oldTask.stylePrompt || allStylePresets.find(preset => preset.id === (oldTask.stylePreset || 'default'))?.prompt || '',
        contentTitle: oldTask.contentTitle || '',
        contentBackground: oldTask.contentBackground || '',
        customInstructions: oldTask.customInstructions || '',
        translationMode: oldTask.translationMode || config.translationMode || 'non_stream',
        subtitleFormat: (oldTask.subtitleFormat || config.subtitleFormat || 'srt') as any,
        subtitleStylePreset: oldTask.subtitleStylePreset || config.subtitleStylePreset || 'bilingual_simple',
        subtitleStyle: oldTask.subtitleStyle ? normalizeSubtitleStyle(oldTask.subtitleStyle, oldTask.outputMode || 'translated') : undefined,
        bilingualLayout: (oldTask.bilingualLayout || config.bilingualLayout || 'translated_first') as any,
        trackPolicy: oldTask.trackPolicy,
        forceRetranslate: true,
        batchId: batch?.id
      })

      await enqueueTask(newTaskId)
      if (batch) {
        const refreshed = TaskBatchService.refresh(batch.id)
        if (refreshed) void NotificationService.notifyBatchEvent(refreshed, 'batch_created').catch(error => logger.warn({ err: { message: error?.message || String(error) }, batchId: refreshed.id, event: 'batch_created' }, 'failed to enqueue batch notification'))
      }
      return { taskId: newTaskId, taskIds: [newTaskId], retriedFrom: body.retryTaskId }
    }

    if (files && Array.isArray(files) && files.length > 0) {
      const normalized = files.map((entry): BatchFileEntry => {
        if (typeof entry === 'string') return { path: entry, rootId }
        return { ...entry, rootId: entry.rootId ?? rootId } as BatchFileEntry
      })
      const deduped = dedupeEpisodes === true
        ? await dedupeBatchEntries(normalized)
        : { files: normalized, skipped: [], duplicateGroups: 0 }

      const pendingEnqueue: string[] = []
      let batchFailure: any = null
      try {
        for (const entry of deduped.files) {
          const result = await processFile({ ...entry, persistSeriesProfile: false, deferEnqueue: true })
          taskIds.push(result.taskId)
          if (result.reused) reusedActive += 1
          else pendingEnqueue.push(result.taskId)
        }
      } catch (error) {
        batchFailure = error
      }

      await enqueueTasks(pendingEnqueue)
      if (batchFailure) {
        cleanupEmptyBatch()
        throw batchFailure
      }

      if (taskIds.length === 0) {
        cleanupEmptyBatch()
        throw apiError(400, 'No valid files or tracks found')
      }
      if (batch) {
        const refreshed = TaskBatchService.refresh(batch.id)
        if (refreshed) void NotificationService.notifyBatchEvent(refreshed, 'batch_created').catch(error => logger.warn({ err: { message: error?.message || String(error) }, batchId: refreshed.id, event: 'batch_created' }, 'failed to enqueue batch notification'))
      }
      return {
        taskIds,
        taskId: taskIds[0],
        batchId: batch?.id,
        skippedDuplicates: deduped.skipped.length,
        duplicateGroups: deduped.duplicateGroups,
        reusedActive
      }
    }

    if (!filePath) {
      throw apiError(400, 'File path or files array is required')
    }

    const result = await processFile({ path: filePath, rootId, sourceType, trackIndex, trackPolicy, persistSeriesProfile: true })
    if (batch) {
      const refreshed = TaskBatchService.refresh(batch.id)
      if (refreshed) void NotificationService.notifyBatchEvent(refreshed, 'batch_created').catch(error => logger.warn({ err: { message: error?.message || String(error) }, batchId: refreshed.id, event: 'batch_created' }, 'failed to enqueue batch notification'))
    }
    return { taskId: result.taskId, taskIds: [result.taskId], batchId: batch?.id, reusedActive: result.reused ? 1 : 0 }
  } catch (error) {
    cleanupEmptyBatch()
    throw error
  }
})
