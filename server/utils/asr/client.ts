import { existsSync, openAsBlob, readFileSync, rmSync, statSync } from 'fs'
import { basename, dirname, join } from 'path'
import { Agent, fetch as undiciFetch, FormData as UndiciFormData } from 'undici'
import type { SubtitleEntry } from '../../../types'
import { useDb } from '../db'
import { logger } from '../logger'
import { scheduleLongTimeout } from '../longTimeout'
import { SubtitleService } from '../subtitle'
import { VideoService } from '../video'
import type { AsrOptions, AsrPersistedResult, AsrResult, AsrSegment, AsrWord } from './types'

function envDuration(name: string, fallback: number) {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

function envNonNegativeInt(name: string, fallback: number) {
  const raw = String(process.env[name] ?? '').trim()
  if (!raw) return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback
}

function finiteNumber(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

const DEFAULT_UPLOAD_TIMEOUT_MS = envDuration('ASR_UPLOAD_TIMEOUT_MS', 30 * 60 * 1000)
const DEFAULT_POLL_TIMEOUT_MS = envDuration('ASR_POLL_TIMEOUT_MS', 30 * 1000)
const DEFAULT_JOB_IDLE_TIMEOUT_MS = envDuration('ASR_JOB_IDLE_TIMEOUT_MS', 30 * 60 * 1000)
const DEFAULT_JOB_ABSOLUTE_TIMEOUT_MS = envDuration('ASR_JOB_ABSOLUTE_TIMEOUT_MS', 6 * 60 * 60 * 1000)
const DEFAULT_POLL_RETRIES = envNonNegativeInt('ASR_POLL_RETRIES', 3)
const CLOUD_TIMEOUT_MS = 30 * 60 * 1000
const CLOUD_MAX_BYTES = 24 * 1024 * 1024
const JOB_POLL_MS = 1500
// 0 表示不启用 undici 自身的超时，长任务超时由请求级 signal 控制。
// undici fetch 默认 headersTimeout 只有 300 秒，长音频同步转写会在 5 分钟时被
// 误判为网络超时。状态轮询另有更短的 per-request 超时，不依赖这个全局 dispatcher。
const asrDispatcher = new Agent({
  headersTimeout: 0,
  bodyTimeout: 0
})

export function resolveAsrTimeouts(options: AsrOptions) {
  return {
    upload: Math.max(60_000, finiteNumber(options.uploadTimeoutMs, DEFAULT_UPLOAD_TIMEOUT_MS)),
    poll: Math.max(1_000, finiteNumber(options.pollTimeoutMs, DEFAULT_POLL_TIMEOUT_MS)),
    idle: Math.max(60_000, finiteNumber(options.jobIdleTimeoutMs, DEFAULT_JOB_IDLE_TIMEOUT_MS)),
    absolute: Math.max(10 * 60 * 1000, finiteNumber(options.jobAbsoluteTimeoutMs, DEFAULT_JOB_ABSOLUTE_TIMEOUT_MS))
  }
}

async function audioBlob(filePath: string): Promise<Blob> {
  try {
    return await openAsBlob(filePath, { type: 'audio/wav' })
  } catch {
    return new Blob([readFileSync(filePath)], { type: 'audio/wav' })
  }
}

function asrFetch(input: string, init: Record<string, any> = {}) {
  // 必须使用 undici 自带的 fetch：Node 全局 fetch 使用内置的另一个 undici 版本，
  // 把外部 undici 的 Agent 传给它会在新版 undici 上抛出 UND_ERR_INVALID_ARG。
  return undiciFetch(input, { ...init, dispatcher: asrDispatcher } as any) as unknown as Promise<Response>
}

function combineSignal(signal: AbortSignal | undefined, timeout: AbortController): AbortSignal {
  if (!signal) return timeout.signal
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout.signal])
  return signal
}

function normalizeBaseUrl(value: string) {
  return String(value || '').trim().replace(/\/+$/, '')
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function isAsrNetworkError(error: any) {
  if (error?.name === 'AbortError') return false
  const text = `${error?.message || ''} ${error?.cause?.code || ''} ${error?.cause?.message || ''}`.toLowerCase()
  return /fetch failed|econnrefused|econnreset|enotfound|etimedout|network|socket|other side closed/.test(text)
}

function describeAsrError(error: any) {
  const cause = error?.cause
  return String(cause?.code || cause?.message || error?.message || error || '未知错误')
}

function nonRetryableError(message: string) {
  const error: any = new Error(message)
  error.noRetry = true
  return error
}

function buildAsrForm(fileName: string, audio: Blob, options: AsrOptions, engine: string) {
  const form = new UndiciFormData()
  form.append('file', audio, fileName)
  form.append('model', options.model || 'small')
  form.append('language', options.language || 'auto')
  if (options.device) form.append('device', options.device)
  if (options.computeType) form.append('compute_type', options.computeType)
  form.append('vad', String(options.vad !== false))
  form.append('word_timestamps', String(options.wordTimestamps !== false))
  if (engine !== 'auto') form.append('engine', engine)
  if (options.preprocess && options.preprocess !== 'off') form.append('preprocess', options.preprocess)
  if (options.diarize) form.append('diarize', 'true')
  return form
}

function normalizeLocalResult(data: any): AsrResult {
  if (!data || typeof data !== 'object') {
    throw new Error('ASR 任务已完成但未返回结果')
  }
  if (!Array.isArray(data.segments)) {
    throw new Error('ASR 返回结果格式异常：缺少带时间轴的 segments 字段')
  }
  const segments = data.segments.filter((segment: AsrSegment) => String(segment.text || '').trim())
  return {
    ...data,
    language: String(data.language || 'unknown'),
    duration: Number(data.duration || segments[segments.length - 1]?.end || 0),
    text: String(data.text || segments.map((segment: AsrSegment) => segment.text).join(' ')),
    segments
  }
}

async function transcribeLocal(baseUrl: string, fileName: string, audio: Blob, options: AsrOptions, engine: string, signal?: AbortSignal): Promise<AsrResult> {
  const timeouts = resolveAsrTimeouts(options)
  const timeout = new AbortController()
  const cancelAbsoluteTimeout = scheduleLongTimeout(timeouts.absolute, () => timeout.abort())
  const headers: Record<string, string> = {}
  if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`
  try {
    const response = await asrFetch(`${baseUrl}/v1/audio/transcriptions`, {
      method: 'POST',
      headers,
      body: buildAsrForm(fileName, audio, options, engine),
      signal: combineSignal(signal, timeout)
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`ASR 请求失败 (${response.status}): ${detail.slice(0, 500)}`)
    }
    return normalizeLocalResult(await response.json())
  } catch (error: any) {
    if (signal?.aborted) throw new Error('任务已取消')
    if (timeout.signal.aborted) {
      throw new Error(`ASR 同步识别超过最长执行时间（${Math.round(timeouts.absolute / 3600000)} 小时），已中止`)
    }
    throw error
  } finally {
    cancelAbsoluteTimeout()
  }
}

async function cancelRemoteJob(baseUrl: string, jobId: string, headers: Record<string, string>) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    await asrFetch(`${baseUrl}/v1/audio/transcriptions/jobs/${jobId}/cancel`, {
      method: 'POST',
      headers,
      signal: controller.signal
    })
  } catch { /* best effort */ } finally {
    clearTimeout(timer)
  }
}

async function transcribeLocalJob(
  baseUrl: string,
  fileName: string,
  audio: Blob,
  options: AsrOptions,
  engine: string,
  signal?: AbortSignal
): Promise<AsrResult | null> {
  const headers: Record<string, string> = {}
  if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`
  const timeouts = resolveAsrTimeouts(options)

  const uploadTimeout = new AbortController()
  const cancelUploadTimeout = scheduleLongTimeout(timeouts.upload, () => uploadTimeout.abort())
  let createStatus = 0
  let createDetail = ''
  let created: any = null
  try {
    const create = await asrFetch(`${baseUrl}/v1/audio/transcriptions/jobs`, {
      method: 'POST',
      headers,
      body: buildAsrForm(fileName, audio, options, engine),
      signal: combineSignal(signal, uploadTimeout)
    })
    createStatus = create.status
    if (create.ok) {
      created = await create.json() as any
    } else {
      createDetail = await create.text().catch(() => '')
    }
  } catch (error: any) {
    if (signal?.aborted) throw new Error('任务已取消')
    if (uploadTimeout.signal.aborted) throw new Error(`ASR 音频上传超时（${Math.round(timeouts.upload / 60000)} 分钟），请检查 ASR 服务和网络`)
    throw new Error(`ASR 任务创建失败：${describeAsrError(error)}`)
  } finally {
    cancelUploadTimeout()
  }
  if (createStatus === 404 || createStatus === 405) return null
  if (createStatus < 200 || createStatus >= 300) {
    throw new Error(`ASR 任务创建失败 (${createStatus}): ${createDetail.slice(0, 500)}`)
  }
  const jobId = String(created?.jobId || '')
  if (!jobId) return null
  options.onProgress?.(0, 'ASR 任务已创建，正在等待模型...')

  const startedAt = Date.now()
  let lastActivityAt = startedAt
  let lastProgress = -1
  let lastMessage = ''
  let pollFailures = 0

  const failAndCancel = async (message: string): Promise<never> => {
    await cancelRemoteJob(baseUrl, jobId, headers)
    throw new Error(message)
  }

  try {
    while (true) {
      if (signal?.aborted) {
        await cancelRemoteJob(baseUrl, jobId, headers)
        throw new Error('任务已取消')
      }

      const elapsed = Date.now() - startedAt
      if (elapsed > timeouts.absolute) {
        const minutes = Math.round(elapsed / 60000)
        await failAndCancel(`ASR 任务超过最长执行时间（${minutes} 分钟），已取消远端任务；最后一次进度 ${lastProgress >= 0 ? lastProgress : 0}% ${lastMessage}`)
      }

      const idleMs = Date.now() - lastActivityAt
      if (idleMs > timeouts.idle) {
        const minutes = Math.round(idleMs / 60000)
        await failAndCancel(`ASR 长时间没有进度（${minutes} 分钟），已取消远端任务；最后一次进度 ${lastProgress >= 0 ? lastProgress : 0}% ${lastMessage}`)
      }

      await sleep(Math.max(50, Number(process.env.ASR_POLL_MS || JOB_POLL_MS)))

      const pollTimeout = new AbortController()
      const cancelPollTimeout = scheduleLongTimeout(timeouts.poll, () => pollTimeout.abort())
      let responseStatus = 0
      let responseDetail = ''
      let job: any = null
      try {
        const response = await asrFetch(`${baseUrl}/v1/audio/transcriptions/jobs/${jobId}`, {
          headers,
          signal: combineSignal(signal, pollTimeout)
        })
        responseStatus = response.status
        pollFailures = 0
        if (response.ok) {
          job = await response.json() as any
        } else {
          responseDetail = await response.text().catch(() => '')
        }
      } catch (error: any) {
        if (signal?.aborted) {
          await cancelRemoteJob(baseUrl, jobId, headers)
          throw new Error('任务已取消')
        }
        pollFailures++
        if (pollFailures <= DEFAULT_POLL_RETRIES) {
          await sleep(Math.min(5000, 500 * 2 ** (pollFailures - 1)))
          continue
        }
        await cancelRemoteJob(baseUrl, jobId, headers)
        throw nonRetryableError(`ASR 任务状态获取失败：${describeAsrError(error)}`)
      } finally {
        cancelPollTimeout()
      }
      if (responseStatus < 200 || responseStatus >= 300) {
        await cancelRemoteJob(baseUrl, jobId, headers)
        throw new Error(`ASR 任务状态获取失败 (${responseStatus}): ${responseDetail.slice(0, 300)}`)
      }
      const progress = Number(job.progress)
      const message = String(job.message || '正在识别...')
      if (job.status === 'queued') {
        // 多个任务会在 ASR 服务内串行推理；排队等待不应触发“无进度”超时。
        lastActivityAt = Date.now()
        lastMessage = message
      } else if (Number.isFinite(progress) && (progress !== lastProgress || message !== lastMessage)) {
        lastProgress = progress
        lastMessage = message
        lastActivityAt = Date.now()
      }
      options.onProgress?.(Number.isFinite(progress) ? progress : 0, message)
      if (job.status === 'done') return normalizeLocalResult(job.result)
      if (job.status === 'error') throw new Error(String(job.error || 'ASR 识别失败'))
      if (job.status === 'cancelled') throw new Error('ASR 任务已取消')
    }
  } finally {
    // no-op: per-request timers are cleared above
  }
}

async function transcribeLocalWithRetry(baseUrl: string, fileName: string, audio: Blob, options: AsrOptions, engine: string, signal?: AbortSignal): Promise<AsrResult> {
  let lastError: any
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const jobResult = await transcribeLocalJob(baseUrl, fileName, audio, options, engine, signal)
      if (jobResult) return jobResult
      options.onProgress?.(0, 'ASR 服务不支持进度上报，等待识别完成...')
      return await transcribeLocal(baseUrl, fileName, audio, options, engine, signal)
    } catch (error: any) {
      lastError = error
      if (error?.noRetry || !isAsrNetworkError(error) || signal?.aborted || attempt === 2) break
      await sleep(600 * (attempt + 1))
    }
  }
  throw lastError
}

function asrCandidates(baseUrl: string) {
  const candidates = [baseUrl]
  const local = normalizeBaseUrl(process.env.ASR_INTERNAL_URL || 'http://127.0.0.1:8000')
  if (local && local !== baseUrl && (process.env.SUBX_ALL_IN_ONE === 'true' || /subx-asr/i.test(baseUrl))) {
    candidates.push(local)
  }
  return candidates
}

function isCjkLanguage(language: string) {
  return /^(zh|ja|ko|th)/i.test(String(language || ''))
}

function isLikelyHallucination(segment: AsrSegment) {
  const text = String(segment.text || '').trim()
  if (!text) return true
  const normalized = text.toLowerCase()
  if (/^thank(s| you) for watching[.!]?$/i.test(text)) return true
  if (/^subtitles? by\b/i.test(text)) return true
  if (/^字幕由.+提供/.test(text)) return true
  if (/^请不吝点赞/.test(text)) return true
  if (/^amara\.org/i.test(text)) return true
  if (/^www\./i.test(text)) return true
  const words = (segment.words || []).map(word => String(word.word || '').trim().toLowerCase()).filter(Boolean)
  if (words.length >= 4 && new Set(words).size === 1) return true
  if (normalized === 'you' || normalized === 'thank you') return false
  return false
}

function wordConfidence(words: AsrWord[] | undefined): number | undefined {
  const values = (words || []).map(word => Number(word.probability)).filter(value => Number.isFinite(value) && value > 0)
  if (!values.length) return undefined
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function splitSegment(segment: AsrSegment, maxChars: number): AsrSegment[] {
  const words = segment.words || []
  const text = String(segment.text || '').trim()
  if (words.length < 2 || Array.from(text).length <= maxChars) return [segment]

  const pieces: AsrSegment[] = []
  let current: AsrWord[] = []
  let currentChars = 0
  let start = words[0]?.start ?? segment.start

  const flush = () => {
    if (!current.length) return
    const pieceText = current.map(word => String(word.word || '')).join('').trim()
    if (pieceText) {
      const pieceWords = [...current]
      pieces.push({
        ...segment,
        id: pieces.length + 1,
        start,
        end: pieceWords[pieceWords.length - 1]?.end ?? segment.end,
        text: pieceText,
        words: pieceWords,
        confidence: wordConfidence(pieceWords) ?? segment.confidence
      })
    }
    current = []
    currentChars = 0
  }

  for (const word of words) {
    const value = String(word.word || '')
    const length = Array.from(value).length
    const punctuationBreak = /[。！？!?；;，,、]$/.test(value.trim()) && currentChars >= Math.max(6, Math.floor(maxChars * 0.45))
    if (current.length > 0 && (currentChars + length > maxChars || punctuationBreak)) {
      flush()
      start = word.start
    }
    current.push(word)
    currentChars += length
  }
  flush()
  return pieces.length ? pieces : [segment]
}

function seconds(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0
}

function mapCloudWords(segments: AsrSegment[], words: any[]): AsrSegment[] {
  if (!Array.isArray(words) || !words.length) return segments
  return segments.map(segment => {
    const segmentWords = words
      .filter(word => seconds(word.start) < segment.end && seconds(word.end) > segment.start)
      .map(word => ({
        start: seconds(word.start),
        end: seconds(word.end),
        word: String(word.word || word.text || ''),
        probability: Number(word.probability)
      }))
      .filter(word => word.word)
    return {
      ...segment,
      words: segmentWords,
      confidence: segment.confidence || wordConfidence(segmentWords)
    }
  })
}

async function transcribeCloud(filePath: string, options: AsrOptions, signal?: AbortSignal): Promise<AsrResult> {
  if (!options.cloudEnabled) throw new Error('云 ASR 未启用')
  const baseUrl = normalizeBaseUrl(options.cloudBaseUrl || 'https://api.openai.com/v1')
  if (!baseUrl) throw new Error('云 ASR 地址未配置')

  let uploadPath = filePath
  let tempPath = ''
  try {
    if (statSync(filePath).size > CLOUD_MAX_BYTES) {
      tempPath = join(dirname(filePath), `${basename(filePath)}.cloud.mp3`)
      await VideoService.compressAudioForCloud(filePath, tempPath)
      uploadPath = tempPath
    }
    if (statSync(uploadPath).size > CLOUD_MAX_BYTES) {
      throw new Error('云 ASR 单文件超过 24MB，请缩短音频或使用本地 ASR')
    }

    const form = new UndiciFormData()
    form.append('file', new Blob([readFileSync(uploadPath)], { type: uploadPath.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav' }), basename(uploadPath))
    form.append('model', options.cloudModel || 'whisper-1')
    form.append('response_format', 'verbose_json')
    if (options.language && options.language !== 'auto') form.append('language', options.language)

    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), CLOUD_TIMEOUT_MS)
    const headers: Record<string, string> = {}
    if (options.cloudApiKey) headers.Authorization = `Bearer ${options.cloudApiKey}`
    const started = Date.now()
    try {
      const response = await asrFetch(`${baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers,
        body: form,
        signal: combineSignal(signal, timeout)
      })
      if (!response.ok) {
        const detail = await response.text().catch(() => '')
        throw new Error(`云 ASR 请求失败 (${response.status}): ${detail.slice(0, 500)}`)
      }
      const data = await response.json() as any
      const rawSegments = Array.isArray(data.segments) && data.segments.length
        ? data.segments
        : [{ start: 0, end: Number(data.duration || 0), text: String(data.text || '') }]
      let segments: AsrSegment[] = rawSegments
        .map((segment: any, index: number) => {
          const avgLogprob = Number(segment.avg_logprob)
          const confidence = Number.isFinite(avgLogprob) ? Math.max(0, Math.min(1, Math.exp(avgLogprob))) : 0
          return {
            id: index + 1,
            start: seconds(segment.start),
            end: seconds(segment.end),
            text: String(segment.text || '').trim(),
            avgLogprob: Number.isFinite(avgLogprob) ? avgLogprob : undefined,
            noSpeechProb: Number(segment.no_speech_prob || 0),
            confidence,
            words: []
          }
        })
        .filter((segment: AsrSegment) => segment.text)
      segments = mapCloudWords(segments, data.words)
      if (!segments.length) throw new Error('云 ASR 未返回可用字幕分段')
      const duration = Number(data.duration || segments[segments.length - 1]?.end || 0)
      const elapsed = Math.max(0.001, (Date.now() - started) / 1000)
      return {
        task: 'transcribe',
        engine: 'cloud',
        provider: 'cloud',
        model: options.cloudModel || 'whisper-1',
        device: 'cloud',
        computeType: 'api',
        language: String(data.language || options.language || 'unknown'),
        duration,
        elapsed,
        rtf: duration > 0 ? elapsed / duration : 0,
        text: String(data.text || segments.map(segment => segment.text).join(' ')),
        segments
      }
    } finally {
      clearTimeout(timer)
    }
  } finally {
    if (tempPath && existsSync(tempPath)) {
      try { rmSync(tempPath, { force: true }) } catch { /* ignore */ }
    }
  }
}

export const AsrService = {
  async transcribe(filePath: string, options: AsrOptions, signal?: AbortSignal): Promise<AsrResult> {
    const engine = options.engine || 'auto'
    if (engine === 'cloud') return transcribeCloud(filePath, options, signal)

    const baseUrl = normalizeBaseUrl(options.baseUrl)
    if (!baseUrl) {
      if (options.cloudEnabled) return transcribeCloud(filePath, options, signal)
      throw new Error('ASR 地址未配置')
    }

    const audio = await audioBlob(filePath)
    const fileName = basename(filePath)
    const candidates = asrCandidates(baseUrl)
    let localError: any = null

    for (const candidate of candidates) {
      try {
        if (candidate !== baseUrl) {
          logger.warn({ baseUrl, candidate, err: { message: describeAsrError(localError) } }, 'ASR base url failed, trying built-in candidate')
        }
        const result = await transcribeLocalWithRetry(candidate, fileName, audio, options, engine, signal)
        if ((result.segments?.length || 0) === 0 && options.vad !== false && result.engine !== 'whisper-cpp' && options.engine !== 'whisper-cpp' && !signal?.aborted) {
          logger.warn({ candidate }, 'ASR returned no speech segments, retrying with VAD disabled')
          try {
            options.onProgress?.(0, '未检测到语音，正在关闭 VAD 重试...')
            const retry = await transcribeLocalWithRetry(candidate, fileName, audio, { ...options, vad: false }, engine, signal)
            if ((retry.segments?.length || 0) > 0) {
              return {
                ...retry,
                diagnostics: {
                  ...(retry.diagnostics || {}),
                  emptyVadRetry: true
                }
              }
            }
          } catch (retryError: any) {
            if (signal?.aborted) throw retryError
            logger.warn({ err: { message: retryError?.message || String(retryError) }, candidate }, 'ASR VAD-disabled retry failed, keeping empty result')
          }
        }
        return result
      } catch (error: any) {
        localError = error
        if (!isAsrNetworkError(error)) break
      }
    }

    if (isAsrNetworkError(localError)) {
      localError = new Error(`无法连接 ASR 服务（已尝试 ${candidates.join(' / ')}）：${describeAsrError(localError)}`)
    }

    if (options.cloudEnabled && options.cloudFallback !== false) {
      try {
        logger.warn({ err: { message: localError?.message || String(localError) } }, 'local ASR failed, trying cloud ASR fallback')
        const result = await transcribeCloud(filePath, options, signal)
        return { ...result, preprocessWarning: `本地 ASR 失败，已使用云兜底：${localError?.message || localError}` }
      } catch (cloudError: any) {
        throw new Error(`本地 ASR 失败：${localError?.message || localError}；云 ASR 兜底失败：${cloudError?.message || cloudError}`)
      }
    }
    throw localError
  },

  toSubtitleEntries(result: AsrResult): SubtitleEntry[] {
    const maxChars = isCjkLanguage(result.language) ? 18 : 42
    const entries: SubtitleEntry[] = []

    for (const segment of result.segments) {
      if (isLikelyHallucination(segment)) continue
      for (const piece of splitSegment(segment, maxChars)) {
        const text = String(piece.text || '').trim()
        if (!text) continue
        const startMs = Math.max(0, Math.round(Number(piece.start || 0) * 1000))
        const endMs = Math.max(startMs + 300, Math.round(Number(piece.end || 0) * 1000))
        const confidence = Number(piece.confidence || 0)
        entries.push({
          id: String(entries.length + 1),
          startTime: SubtitleService.msToSrtTime(startMs),
          endTime: SubtitleService.msToSrtTime(endMs),
          text,
          translatedText: '',
          ...(confidence > 0 ? { asrConfidence: confidence } : {})
        } as SubtitleEntry)
      }
    }

    return entries
  },

  persistResult(taskId: string, result: AsrResult): AsrPersistedResult {
    const db = useDb()
    const confidenceValues = result.segments.map(segment => Number(segment.confidence || 0)).filter(value => value > 0)
    const confidence = confidenceValues.length
      ? confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length
      : 0

    const run = db.prepare(`
      INSERT INTO transcription_runs (task_id, engine, model, device, language, duration_ms, rtf, confidence, raw_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `).run(
      taskId,
      result.engine || 'faster-whisper',
      result.model || '',
      result.device || '',
      result.language || 'unknown',
      Math.round(Number(result.duration || 0) * 1000),
      Number(result.rtf || 0),
      confidence,
      JSON.stringify({
        task: result.task,
        engine: result.engine,
        model: result.model,
        device: result.device,
        computeType: result.computeType,
        language: result.language,
        duration: result.duration,
        elapsed: result.elapsed,
        rtf: result.rtf,
        segmentCount: result.segments.length,
        diagnostics: result.diagnostics
      })
    )

    const runId = Number(run.lastInsertRowid)
    const stmt = db.prepare(`
      INSERT INTO asr_segments (run_id, start_ms, end_ms, text, words_json, confidence, no_speech_prob, speaker, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `)
    for (const segment of result.segments) {
      stmt.run(
        runId,
        Math.round(Number(segment.start || 0) * 1000),
        Math.round(Number(segment.end || 0) * 1000),
        String(segment.text || ''),
        JSON.stringify((segment.words || []).slice(0, 100)),
        Number(segment.confidence || 0),
        Number(segment.noSpeechProb || 0),
        segment.speaker || null
      )
    }
    return { runId, confidence }
  }
}
