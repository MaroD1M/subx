/**
 * Task queue and end-to-end processing pipeline.
 *
 * Responsibilities: persistent queue claim/recovery, subtitle/ASR/OCR source
 * resolution, translation orchestration, quality checks, review persistence, export and task
 * lifecycle events. Keep long-running work out of request handlers.
 */

import { join, dirname } from 'path'
import { existsSync, rmSync, readdirSync } from 'fs'
import { EventEmitter } from 'events'
import { useDb } from './db'
import { apiError } from './apiError'
import { parseTimestamp, toUtcIsoString } from '~~/shared/time'
import { SubtitleService } from './subtitle'
import { TranslationService } from './translation'
import { persistReviewEntries } from './taskSupport'
import { TaskQueue } from './taskQueue'
import { TaskCancelledError, TaskPausedError, assertTaskNotCancelled, cancelledTaskIds, isTaskCancelled, taskAbortControllers } from './taskState'
import { releaseAudioLease, removeCachedAudio } from './asr/audioCache'
import { markTaskActive, unmarkTaskActive } from './activeTasks'
import { ConfigService } from './config'
import { classifyTaskError } from './taskError'
import { logger } from './logger'
import { resolveTaskLogCategory, writeTaskLog } from './taskLog'
import { finalizeTaskOutput } from './taskFinalize'
import { prepareTaskSource } from './taskSource'
import { translateSubtitles } from './taskTranslate'
import { SeriesService } from './series'
import type { TranslationTask, TaskStatus } from '~~/types'
import { deriveOutputBaseName, isSafeOutputSuffix } from './outputNaming'
import { isPathInside } from './pathSafety'
import { acquireOutputLocks } from './outputLock'
import { normalizeSubtitleStyle } from '~~/shared/subtitleStyles'
import { CostService } from './cost'
import { NotificationService } from './notifications'
import { getTaskRetryContext, retryDelaySeconds, shouldRetryTaskError } from './taskRetry'
import { toDbUtcTimestamp } from '~~/shared/time'
import { buildChineseVariantPaths } from './chineseVariant'

export const taskEvents = new EventEmitter()
taskEvents.setMaxListeners(0)
export function removeTaskArtifacts(taskId: string) {
    try {
        const logFile = join(process.cwd(), 'db', 'logs', `task_${taskId}.log`)
        if (existsSync(logFile)) rmSync(logFile, { force: true })
    } catch { /* ignore */ }

    try {
        const tempDir = join(process.cwd(), 'temp')
        if (!existsSync(tempDir)) return
        for (const name of readdirSync(tempDir)) {
            if (name.startsWith(`${taskId}.`) || name === `download_orig_${taskId}.srt`) {
                rmSync(join(tempDir, name), { force: true })
            }
        }
    } catch { /* ignore */ }
}

function readLatestTaskProgress(taskId: string): { progress: number, stepProgress: number | null } {
    try {
        const row = useDb().prepare('SELECT progress, step_progress, step_message FROM tasks WHERE task_id = ?').get(taskId) as { progress?: number, step_progress?: number | null, step_message?: string | null } | undefined
        return {
            progress: Number(row?.progress ?? 0),
            stepProgress: row?.step_progress == null ? null : Number(row.step_progress)
        }
    } catch {
        return { progress: 0, stepProgress: null }
    }
}

function allocateHistorySeq(db: any): number {
    db.prepare('INSERT OR IGNORE INTO task_sequence (id, next_value) VALUES (1, 1)').run()
    const row = db.prepare('UPDATE task_sequence SET next_value = next_value + 1 WHERE id = 1 RETURNING next_value - 1 AS value').get() as { value?: number } | undefined
    return Math.max(1, Number(row?.value || 1))
}

export const TaskService = {
    async createTask(task: Partial<TranslationTask>): Promise<TranslationTask> {
        const db = useDb()
        const subtitleStyle = task.subtitleStyle ? normalizeSubtitleStyle(task.subtitleStyle, task.outputMode) : undefined
        const historySeq = allocateHistorySeq(db)
        const stmt = db.prepare(`
      INSERT INTO tasks (
        task_id, file_path, root_id, source_type, track_index, model, target_lang, output_mode, style_preset, style_prompt, source_lang, source_subtitle_path, asr_run_id, asr_confidence, asr_checkpoint_key, force_asr_refresh, origin, watch_event_id, content_title, content_background, custom_instructions, translation_mode, subtitle_format, subtitle_style_preset, subtitle_style_json, bilingual_layout, force_retranslate, status, progress, track_policy_json, series_key, batch_id, history_seq, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `)
        stmt.run(
            task.taskId,
            task.filePath,
            task.rootId || null,
            task.sourceType,
            task.trackIndex,
            task.model,
            task.targetLanguage,
            task.outputMode,
            task.stylePreset || 'default',
            task.stylePrompt || null,
            task.sourceLanguage || null,
            task.sourceSubtitlePath || null,
            task.asrRunId || null,
            task.asrConfidence ?? null,
            task.asrCheckpointKey || null,
            task.forceAsrRefresh === false ? 0 : 1,
            task.origin === 'automation' ? 'automation' : 'manual',
            task.watchEventId || null,
            task.contentTitle || null,
            task.contentBackground || null,
            task.customInstructions || null,
            task.translationMode || 'non_stream',
            task.subtitleFormat || 'srt',
            subtitleStyle?.presetId || task.subtitleStylePreset || 'bilingual_simple',
            subtitleStyle ? JSON.stringify(subtitleStyle) : null,
            task.bilingualLayout || 'translated_first',
            task.forceRetranslate ? 1 : 0,
            'queued',
            0,
            JSON.stringify(task.trackPolicy || {}),
            task.seriesKey || null,
            task.batchId || null,
            historySeq
        )
        writeTaskLog(task.taskId!, 'queued', 'info', '任务已创建，等待执行')
        void NotificationService.notifyTaskEvent(task.taskId!, 'task_queued').catch(error => console.warn('[Task] Failed to enqueue task notification:', error?.message || error))
        if (task.seriesKey && task.filePath) {
            try {
                SeriesService.ensureProfile(task.rootId, task.filePath)
            } catch (error: any) {
                console.warn('[Series] Failed to ensure series profile:', error?.message || error)
            }
        }
        console.log(`[Task] 创建任务: ${task.taskId} 文件: ${task.filePath}`)
        return this.getTask(task.taskId!)
    },

    getTask(taskId: string): TranslationTask {
        const db = useDb()
        const task = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId) as any
        if (!task) throw apiError(404, '任务不存在')
        let queueSortOrder: number | undefined
        let queueWaitStartedAt: string | undefined
        try {
            const job = db.prepare('SELECT sort_order, wait_started_at FROM task_jobs WHERE task_id = ?').get(taskId) as { sort_order?: number | null, wait_started_at?: string | null } | undefined
            queueSortOrder = job?.sort_order == null ? undefined : Number(job.sort_order)
            queueWaitStartedAt = job?.wait_started_at ? toUtcIsoString(job.wait_started_at) : undefined
        } catch { /* queue metadata is optional */ }
        const subtitleStyle = (() => {
            if (!task.subtitle_style_json) return undefined
            try { return normalizeSubtitleStyle(JSON.parse(task.subtitle_style_json), task.output_mode) } catch { return undefined }
        })()
        return {
            ...task,
            taskId: task.task_id,
            filePath: task.file_path,
            rootId: task.root_id,
            seriesKey: task.series_key || undefined,
            batchId: task.batch_id || undefined,
            batchName: task.batch_name || undefined,
            batchStatus: task.batch_status || undefined,
            sourceType: task.source_type,
            trackIndex: task.track_index,
            targetLanguage: task.target_lang,
            outputMode: task.output_mode,
            stylePreset: task.style_preset || 'default',
            stylePrompt: task.style_prompt || '',
            sourceLanguage: task.source_lang || '',
            sourceSubtitlePath: task.source_subtitle_path || '',
            asrRunId: task.asr_run_id || undefined,
            asrConfidence: task.asr_confidence ?? undefined,
            asrCheckpointKey: task.asr_checkpoint_key || undefined,
            forceAsrRefresh: Boolean(task.force_asr_refresh),
            origin: task.origin === 'automation' ? 'automation' : 'manual',
            watchEventId: task.watch_event_id || undefined,
            contentTitle: task.content_title || '',
            contentBackground: task.content_background || '',
            customInstructions: task.custom_instructions || '',
            translationMode: task.translation_mode || 'non_stream',
            subtitleFormat: task.subtitle_format || 'srt',
            subtitleStylePreset: subtitleStyle?.presetId || task.subtitle_style_preset || 'bilingual_simple',
            subtitleStyle,
            bilingualLayout: task.bilingual_layout || 'translated_first',
            trackPolicy: (() => {
                try { return JSON.parse(task.track_policy_json || '{}') } catch { return {} }
            })(),
            forceRetranslate: !!task.force_retranslate,
            stepProgress: Number(task.step_progress || 0),
            stepMessage: task.step_message || '',
            totalChunks: task.total_chunks,
            completedChunks: task.done_chunks,
            createdAt: toUtcIsoString(task.created_at),
            updatedAt: toUtcIsoString(task.updated_at),
            startedAt: task.started_at ? toUtcIsoString(task.started_at) : undefined,
            stepStartedAt: task.step_started_at ? toUtcIsoString(task.step_started_at) : undefined,
            finishedAt: task.finished_at ? toUtcIsoString(task.finished_at) : undefined,
            pausedAt: task.paused_at ? toUtcIsoString(task.paused_at) : undefined,
            pausedTotalMs: Number(task.paused_total_ms || 0),
            queuedAt: task.queued_at ? toUtcIsoString(task.queued_at) : undefined,
            waitTotalMs: Number(task.wait_total_ms || 0),
            activeTotalMs: Number(task.active_total_ms || 0),
            retryWaitTotalMs: Number(task.retry_wait_total_ms || 0),
            attemptStartedAt: task.attempt_started_at ? toUtcIsoString(task.attempt_started_at) : undefined,
            sortOrder: queueSortOrder,
            waitStartedAt: queueWaitStartedAt,
            pauseRequested: Boolean(task.pause_requested_at),
            pauseRequestedAt: task.pause_requested_at ? toUtcIsoString(task.pause_requested_at) : undefined
        }
    },

    async updateStatus(taskId: string, status: TaskStatus, progress: number, data: any = {}) {
        const db = useDb()
        const existing = db.prepare('SELECT status, progress, total_chunks, step_progress, step_message, error, started_at, step_started_at, finished_at, paused_at, paused_total_ms, pause_requested_at, queued_at, wait_total_ms, active_total_ms, retry_wait_total_ms, attempt_started_at FROM tasks WHERE task_id = ?').get(taskId) as { status?: string, progress?: number, total_chunks?: number, step_progress?: number, step_message?: string | null, error?: string | null, started_at?: string | null, step_started_at?: string | null, finished_at?: string | null, paused_at?: string | null, paused_total_ms?: number, pause_requested_at?: string | null, queued_at?: string | null, wait_total_ms?: number, active_total_ms?: number, retry_wait_total_ms?: number, attempt_started_at?: string | null } | undefined
        const currentStatus = String(existing?.status || '')

        if ((currentStatus === 'cancelled' || currentStatus === 'done' || currentStatus === 'error') && status !== currentStatus) {
            return
        }
        if (currentStatus === 'review' && status !== 'review' && status !== 'done') {
            return
        }
        if (currentStatus === 'paused' && !['paused', 'queued', 'cancelled', 'error', 'done'].includes(status)) {
            return
        }

        let completedChunks: number | null = Number.isFinite(Number(data.completedChunks)) ? Number(data.completedChunks) : null
        const totalChunks = Number(existing?.total_chunks || 0)
        if (status === 'done' && completedChunks === null && totalChunks > 0) {
            completedChunks = totalChunks
        }

        const sameStatus = currentStatus === status
        const requestedStepProgress = Number(data.stepProgress)
        const stepProgress = Number.isFinite(requestedStepProgress)
            ? Math.max(0, Math.min(100, Math.round(requestedStepProgress)))
            : (sameStatus ? Math.max(0, Math.min(100, Number(existing?.step_progress || 0))) : (status === 'done' ? 100 : 0))
        const stepMessage = data.stepMessage !== undefined
            ? (data.stepMessage === null ? null : String(data.stepMessage))
            : (sameStatus ? (existing?.step_message ?? null) : null)

        const nextError = data.error !== undefined
            ? (data.error == null ? null : String(data.error))
            : (existing?.error ?? null)

        const statusChanged = currentStatus !== status
        const now = new Date()
        const nowIso = now.toISOString()
        const processingStatuses = ['probing', 'extracting', 'extracting_audio', 'transcribing', 'ocr', 'parsing', 'translating', 'exporting']
        const processingStarted = processingStatuses.includes(String(status))
        const startedAt = existing?.started_at || (processingStarted ? nowIso : null)
        const stepStartedAt = statusChanged ? nowIso : (existing?.step_started_at || null)
        const terminalStatus = ['done', 'error', 'cancelled', 'review'].includes(status)
        const finishedAt = existing?.finished_at || (terminalStatus ? nowIso : null)
        let activeTotalMs = Number(existing?.active_total_ms || 0)
        let attemptStartedAt = existing?.attempt_started_at || null
        const attemptEnded = terminalStatus || status === 'paused' || status === 'retrying'
        if (statusChanged && attemptEnded && attemptStartedAt) {
            const attemptStart = parseTimestamp(attemptStartedAt)
            if (attemptStart) activeTotalMs += Math.max(0, now.getTime() - attemptStart.getTime())
            attemptStartedAt = null
        }
        let pausedAt = existing?.paused_at || null
        let pausedTotalMs = Number(existing?.paused_total_ms || 0)
        if (statusChanged) {
            if (status === 'paused' && currentStatus !== 'paused') {
                pausedAt = nowIso
            } else if (currentStatus === 'paused' && status !== 'paused') {
                const pauseStart = parseTimestamp(pausedAt)
                if (pauseStart) pausedTotalMs += Math.max(0, now.getTime() - pauseStart.getTime())
                pausedAt = null
            }
        }

        const clearPauseRequest = terminalStatus ? 1 : 0
        const stmt = db.prepare('UPDATE tasks SET status = ?, progress = ?, done_chunks = COALESCE(?, done_chunks), step_progress = ?, step_message = ?, error = ?, started_at = ?, step_started_at = ?, finished_at = ?, paused_at = ?, paused_total_ms = ?, active_total_ms = ?, attempt_started_at = ?, pause_requested_at = CASE WHEN ? = 1 THEN NULL ELSE pause_requested_at END, updated_at = datetime(\'now\') WHERE task_id = ? AND status = ?')
        const info = stmt.run(status, progress, completedChunks, stepProgress, stepMessage, nextError, startedAt, stepStartedAt, finishedAt, pausedAt, pausedTotalMs, activeTotalMs, attemptStartedAt, clearPauseRequest, taskId, currentStatus)
        if (Number(info?.changes || 0) === 0) return

        const payload: any = {
            taskId,
            step: status,
            progress,
            ...data,
            stepProgress,
            stepMessage,
            startedAt: startedAt ? toUtcIsoString(startedAt) : null,
            stepStartedAt: stepStartedAt ? toUtcIsoString(stepStartedAt) : null,
            finishedAt: finishedAt ? toUtcIsoString(finishedAt) : null,
            pausedAt: pausedAt ? toUtcIsoString(pausedAt) : null,
            pausedTotalMs,
            queuedAt: existing?.queued_at ? toUtcIsoString(existing.queued_at) : null,
            waitTotalMs: Number(existing?.wait_total_ms || 0),
            activeTotalMs,
            retryWaitTotalMs: Number(existing?.retry_wait_total_ms || 0),
            attemptStartedAt: attemptStartedAt ? toUtcIsoString(attemptStartedAt) : null,
            pauseRequested: terminalStatus
                ? false
                : (data.pauseRequested !== undefined ? Boolean(data.pauseRequested) : Boolean(existing?.pause_requested_at)),
            pauseRequestedAt: terminalStatus
                ? null
                : (data.pauseRequestedAt ?? (existing?.pause_requested_at ? toUtcIsoString(existing.pause_requested_at) : null))
        }

        if (data.log) {
            const level = status === 'error' ? 'error' : (data.level || 'info')
            const category = data.category || resolveTaskLogCategory(status, level, data.log)
            const logId = writeTaskLog(taskId, status, level, data.log, category)
            taskEvents.emit('progress', { ...payload, level, category, logId })
            if (status === 'done' || status === 'review' || status === 'error' || status === 'cancelled') {
                taskEvents.emit(status, { ...payload, level, category, logId, final: true })
            }
            return
        }

        taskEvents.emit('progress', payload)
        if (status === 'done' || status === 'review' || status === 'error' || status === 'cancelled') {
            taskEvents.emit(status, { ...payload, final: true })
        }
    },

    async process(taskId: string, openaiConfig?: { apiKey: string, baseUrl?: string }) {
        await ConfigService.cleanupLogsIfNeeded()
        assertTaskNotCancelled(taskId)
        const abortController = new AbortController()
        taskAbortControllers.set(taskId, abortController)
        markTaskActive(taskId)
        const signal = abortController.signal
        const tempDir = join(process.cwd(), 'temp')
        let taskForCleanup: TranslationTask | null = null
        let srtPath = ''
        let audioPath = ''
        let keepAsrAudio = false
        let taskSucceeded = false
        let releaseOutputLocks: (() => void) | null = null
        let runtimeConfig: { apiKey: string, baseUrl?: string } | null = openaiConfig || null

        try {
            const task = this.getTask(taskId)
            void NotificationService.notifyTaskEvent(taskId, 'task_started').catch(error => console.warn('[Task] Failed to enqueue start notification:', error?.message || error))
            runtimeConfig = runtimeConfig || await ConfigService.getConfig()
            taskForCleanup = task
            const db = useDb()
            const config = await ConfigService.getConfig()
            const prepared = await prepareTaskSource({
                taskId,
                task,
                config,
                tempDir,
                signal,
                updateStatus: (id, status, progress, data) => this.updateStatus(id, status, progress, data)
            })
            srtPath = prepared.srtPath
            audioPath = prepared.audioPath
            let allEntries = prepared.allEntries
            const inputPath = prepared.inputPath

            const outputExt = task.subtitleFormat === 'both' ? 'ass' : (task.subtitleFormat || 'srt')
            const outputSuffix = task.outputMode === 'original' ? 'original' : String(task.targetLanguage || '')
            if (!['srt', 'ass', 'vtt', 'ttml'].includes(outputExt) || !isSafeOutputSuffix(outputSuffix)) {
                throw new Error('输出格式或目标语言不合法')
            }
            const outputBaseName = deriveOutputBaseName(task.filePath, task.sourceType)
            const embyCompatible = config.embyCompatibleOutput === true && task.sourceType !== 'external'
            const outputPath = embyCompatible
                ? join(dirname(inputPath), `${outputBaseName}.${outputExt}`)
                : join(dirname(inputPath), `${outputBaseName}.${outputSuffix}.${outputExt}`)
            const embyVariantPath = embyCompatible
                ? join(dirname(inputPath), 'SubX', `${outputBaseName}.${outputSuffix}.${outputExt}`)
                : ''
            const outputBasePath = outputPath.replace(/\.[^.]+$/, '')
            const expandOutputPaths = (candidate: string) => task.subtitleFormat === 'both'
                ? [`${candidate.replace(/\.[^.]+$/, '')}.srt`, `${candidate.replace(/\.[^.]+$/, '')}.ass`]
                : [candidate]
            const chineseVariantPaths = config.chineseVariantOutputEnabled === true && task.outputMode !== 'original'
                ? buildChineseVariantPaths(outputPath, embyVariantPath, task.targetLanguage)
                : []
            const plannedOutputPaths = [
                ...expandOutputPaths(outputPath),
                ...(embyVariantPath ? expandOutputPaths(embyVariantPath) : []),
                ...chineseVariantPaths.flatMap(expandOutputPaths)
            ]
            const protectedSourcePaths = [inputPath, srtPath].filter(Boolean)
            if (plannedOutputPaths.some(candidate => protectedSourcePaths.includes(candidate))) {
                throw new Error('输出路径与源字幕文件相同，请更改目标语言或输出模式')
            }
            if (!isPathInside(prepared.rootPath, outputPath) || (embyVariantPath && !isPathInside(prepared.rootPath, embyVariantPath)) || chineseVariantPaths.some(candidate => !isPathInside(prepared.rootPath, candidate))) {
                throw new Error('输出路径超出媒体库范围')
            }
            releaseOutputLocks = acquireOutputLocks([outputPath, embyVariantPath, ...chineseVariantPaths].filter(Boolean))
            keepAsrAudio = Boolean(config.asrKeepAudio)

            const chunkSize = Math.min(50000, Math.max(500, config.chunkSize || 5000))
            const subtitleFormat = task.subtitleFormat || config.subtitleFormat || 'srt'
            const subtitleStylePreset = task.subtitleStylePreset || config.subtitleStylePreset || 'bilingual_simple'
            const subtitleStyle = task.subtitleStyle ? normalizeSubtitleStyle(task.subtitleStyle, task.outputMode) : undefined
            const bilingualLayout = task.bilingualLayout || config.bilingualLayout || 'translated_first'
            console.log(`[Task] Using chunk size: ${chunkSize}`)

            const initialChunks = SubtitleService.chunkByTokens(allEntries, chunkSize)
            const chunks = initialChunks
            const chunkOffsets: number[] = []
            {
                let offset = 0
                for (const chunk of chunks) {
                    chunkOffsets.push(offset)
                    offset += chunk.length
                }
            }
            const totalChunks = chunks.length
            await this.updateStatus(taskId, 'parsing', 28, {
                stepProgress: 100,
                stepMessage: `解析完成，共划分为 ${totalChunks} 个文本块`,
                log: `解析完成，共划分为 ${totalChunks} 个文本块。`
            })
            console.log(`[Task] 任务 ${taskId}: ${allEntries.length} 条字幕 → ${totalChunks} 个块 (chunkSize=${chunkSize})`)

            db.prepare('UPDATE tasks SET total_chunks = ? WHERE task_id = ?').run(totalChunks, taskId)
            task.totalChunks = totalChunks

            if (task.outputMode === 'original') {
                assertTaskNotCancelled(taskId)
                await this.updateStatus(taskId, 'translating', 80, { totalChunks, completedChunks: totalChunks, log: '已选择仅导出原字幕，跳过翻译。' })
                await this.updateStatus(taskId, 'exporting', 90, { stepProgress: 0, stepMessage: '正在导出原字幕文件...', log: '正在导出原字幕文件...' })
                assertTaskNotCancelled(taskId)
                const originalEntries = allEntries.map(entry => ({ ...entry, translatedText: entry.text }))
                const savedPath = await SubtitleService.writeSubtitle(originalEntries, outputPath, 'original', subtitleFormat as any, subtitleStylePreset, bilingualLayout as any, srtPath, subtitleStyle)
                if (embyVariantPath) {
                    await SubtitleService.writeSubtitle(originalEntries, embyVariantPath, 'original', subtitleFormat as any, subtitleStylePreset, bilingualLayout as any, srtPath, subtitleStyle)
                }
                persistReviewEntries(taskId, originalEntries, [])
                await this.updateStatus(taskId, 'exporting', 95, { stepProgress: 100, stepMessage: '文件保存成功', log: `文件保存成功: ${savedPath}` })
                db.prepare('UPDATE tasks SET output_path = ?, updated_at = datetime(\'now\') WHERE task_id = ?').run(savedPath, taskId)
                taskSucceeded = true
                await this.updateStatus(taskId, 'done', 100, { stepProgress: 100, stepMessage: '任务完成' })
                return
            }

            const translated = await translateSubtitles({
                taskId,
                task,
                config,
                runtimeConfig: runtimeConfig!,
                allEntries,
                chunks,
                chunkOffsets,
                totalChunks,
                signal,
                updateStatus: (id, status, progress, data) => this.updateStatus(id, status, progress, data)
            })

            assertTaskNotCancelled(taskId)
            const savedPath = await finalizeTaskOutput({
                taskId,
                task,
                config,
                runtimeConfig: runtimeConfig!,
                translatedEntries: translated.translatedEntries,
                outputPath,
                embyVariantPath,
                srtPath,
                subtitleFormat,
                subtitleStylePreset,
                subtitleStyle,
                bilingualLayout,
                totalChunks,
                stylePrompt: translated.stylePrompt,
                translationContext: translated.translationContext,
                fallbackCount: translated.fallbackCount,
                signal,
                updateStatus: (id, status, progress, data) => this.updateStatus(id, status, progress, data)
            })
            taskSucceeded = true

        } catch (e: any) {
            if (e instanceof TaskPausedError) {
                try {
                    useDb().prepare("UPDATE tasks SET pause_requested_at = NULL, updated_at = datetime('now') WHERE task_id = ?").run(taskId)
                } catch { /* ignore pause flag cleanup failures */ }
                const latest = readLatestTaskProgress(taskId)
                await this.updateStatus(taskId, 'paused', latest.progress, {
                    stepProgress: latest.stepProgress ?? undefined,
                    stepMessage: '任务已暂停，当前识别分段已完成',
                    log: '任务已暂停，当前识别分段已完成。',
                    level: 'warn'
                })
                return
            }
            if (e instanceof TaskCancelledError || isTaskCancelled(taskId)) {
                const latest = readLatestTaskProgress(taskId)
                await this.updateStatus(taskId, 'cancelled', latest.progress, {
                    stepProgress: latest.stepProgress ?? undefined,
                    error: '用户取消任务',
                    stepMessage: '任务已取消',
                    log: '任务已取消，后台执行已停止。',
                    level: 'warn'
                })
                return
            }

            const message = e?.message || 'Unknown error'
            const safeMessage = runtimeConfig?.apiKey ? message.split(runtimeConfig.apiKey).join('***') : message
            const safeStack = runtimeConfig?.apiKey && e?.stack ? String(e.stack).split(runtimeConfig.apiKey).join('***') : String(e?.stack || '')
            const classified = classifyTaskError(safeMessage)
            const retryContext = getTaskRetryContext(taskId)
            if (retryContext
                && retryContext.attempts < retryContext.maxAttempts
                && shouldRetryTaskError(retryContext.policy, classified.type)) {
                const delaySeconds = retryDelaySeconds(retryContext.policy, retryContext.attempts)
                const nextRunAt = toDbUtcTimestamp(new Date(Date.now() + delaySeconds * 1000))
                try {
                    useDb().prepare(`
                        UPDATE task_jobs
                        SET status='queued', next_run_at=?, retry_category=?, last_retry_at=datetime('now'),
                            wait_started_at=datetime('now'),
                            last_error=?, locked_by=NULL, locked_at=NULL, heartbeat_at=NULL, updated_at=datetime('now')
                        WHERE task_id = ?
                    `).run(nextRunAt, classified.type, classified.summary, taskId)
                } catch { /* retry bookkeeping is best effort */ }
                const latest = readLatestTaskProgress(taskId)
                await this.updateStatus(taskId, 'retrying', latest.progress, {
                    stepProgress: latest.stepProgress ?? undefined,
                    stepMessage: `第 ${retryContext.attempts} 次执行失败，${Math.round(delaySeconds)} 秒后自动重试`,
                    log: `[自动重试] ${classified.summary}；将在 ${Math.round(delaySeconds)} 秒后重试（${retryContext.attempts}/${retryContext.maxAttempts}）。`,
                    level: 'warn'
                })
                void NotificationService.notifyTaskEvent(taskId, 'task_retrying').catch(error => console.warn('[Task] Failed to enqueue retry notification:', error?.message || error))
                return
            }
            logger.error({
                taskId,
                baseUrl: runtimeConfig?.baseUrl || 'https://api.openai.com/v1',
                model: taskForCleanup?.model || 'unknown',
                targetLanguage: taskForCleanup?.targetLanguage || 'unknown',
                apiKeyConfigured: Boolean(runtimeConfig?.apiKey),
                responseStatus: e?.response?.status,
                err: {
                    name: e?.name || 'Error',
                    message: safeMessage,
                    code: e?.code,
                    status: e?.status || e?.response?.status,
                    stack: safeStack.split('\n').slice(0, 5).join('\n')
                }
            }, 'task failed')

            const latest = readLatestTaskProgress(taskId)
            await this.updateStatus(taskId, 'error', latest.progress, {
                stepProgress: latest.stepProgress ?? undefined,
                error: `${classified.summary} (${safeMessage})`,
                stepMessage: classified.summary,
                log: `!!! 任务失败: ${classified.summary}${safeStack ? '\n堆栈信息: ' + safeStack.split('\n').slice(0, 3).join('\n') : ''}`
            })
        } finally {
            releaseOutputLocks?.()
            cancelledTaskIds.delete(taskId)
            taskAbortControllers.delete(taskId)
            unmarkTaskActive(taskId)
            if (audioPath) releaseAudioLease(audioPath)
            if (taskForCleanup?.sourceType === 'embedded' && srtPath && existsSync(srtPath)) {
                try {
                    rmSync(srtPath, { force: true })
                    console.log(`[Task] Cleaned up temp file: ${srtPath}`)
                } catch (err) {
                    console.error(`[Task] Failed to clean up temp file: ${srtPath}`, err)
                }
            }
            if (audioPath && existsSync(audioPath) && taskSucceeded && !keepAsrAudio) {
                removeCachedAudio(audioPath)
                console.log(`[Task] Removed cached ASR audio: ${audioPath}`)
            }
            try {
                TranslationService.cleanupPartialFiles(taskId, Number(taskForCleanup?.totalChunks || 0) + 1)
            } catch { /* ignore cleanup failures */ }
            try {
                await CostService.recordTaskCost(taskId)
            } catch { /* cost accounting is best-effort */ }
        }
    }
}

export const globalTaskQueue = new TaskQueue({
  getTask: (taskId) => TaskService.getTask(taskId),
  process: (taskId, config) => TaskService.process(taskId, config)
})
