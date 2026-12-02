import OpenAI from 'openai'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EMPTY_USAGE, type BoundTranslationProvider, type ProviderRequest, type ProviderRuntimeConfig, type ProviderType, type ProviderUsage } from './types'

const REQUEST_TIMEOUT_MS = 5 * 60 * 1000
const LIST_TIMEOUT_MS = 30 * 1000
const IDLE_TIMEOUT_MS = 45 * 1000
const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const OPENCODE_GO_BASE_URL = 'https://opencode.ai/inference/go/openai/v1'

let cachedUserAgent = ''

function subxUserAgent() {
  if (cachedUserAgent) return cachedUserAgent
  let version = String(process.env.SUBX_VERSION || process.env.npm_package_version || '').trim()
  if (!version) {
    try {
      const packagePath = join(process.cwd(), 'package.json')
      if (existsSync(packagePath)) {
        version = String(JSON.parse(readFileSync(packagePath, 'utf-8'))?.version || '').trim()
      }
    } catch { /* version is only cosmetic */ }
  }
  cachedUserAgent = version ? `SubX/${version}` : 'SubX'
  return cachedUserAgent
}

function defaultBaseUrl(type: ProviderType) {
  return type === 'opencode-go' ? OPENCODE_GO_BASE_URL : DEFAULT_BASE_URL
}

function buildDefaultHeaders(config: ProviderRuntimeConfig, type: ProviderType) {
  const headers: Record<string, string> = {
    'User-Agent': subxUserAgent(),
    ...(config.headers || {})
  }
  if (type === 'opencode-go') {
    headers['x-opencode-session'] = String(config.sessionId || 'subx').trim() || 'subx'
  }
  return headers
}

function usageFrom(raw: any): ProviderUsage {
  return {
    promptTokens: Number(raw?.prompt_tokens || 0),
    completionTokens: Number(raw?.completion_tokens || 0),
    totalTokens: Number(raw?.total_tokens || 0)
  }
}

function combineSignal(signal: AbortSignal | undefined, idle: AbortController): AbortSignal {
  if (!signal) return idle.signal
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, idle.signal])
  if (signal.aborted) {
    try { idle.abort() } catch { /* ignore */ }
  } else {
    signal.addEventListener('abort', () => {
      try { idle.abort() } catch { /* ignore */ }
    }, { once: true })
  }
  return idle.signal
}

export function createOpenAIProvider(config: ProviderRuntimeConfig, providerType: ProviderType = 'openai-compatible'): BoundTranslationProvider {
  const baseURL = String(config.baseUrl || '').trim().replace(/\/+$/, '') || defaultBaseUrl(providerType)
  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL,
    defaultHeaders: buildDefaultHeaders(config, providerType)
  })

  return {
    type: providerType,
    supportsStreaming: true,

    async listModels() {
      const list = await client.models.list({ timeout: LIST_TIMEOUT_MS })
      const models: Array<{ id: string, owned_by?: string }> = []
      for await (const model of list) {
        models.push({ id: model.id, owned_by: model.owned_by || '' })
      }
      return models.sort((a, b) => a.id.localeCompare(b.id))
    },

    async complete(request: ProviderRequest) {
      const response = await client.chat.completions.create({
        model: request.model || config.model,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.prompt }
        ],
        temperature: request.temperature ?? config.temperature,
        max_tokens: request.maxOutputTokens ?? config.maxOutputTokens,
        stream: false
      } as any, { signal: request.signal, timeout: REQUEST_TIMEOUT_MS }) as any

      return {
        content: String(response.choices?.[0]?.message?.content || ''),
        usage: response.usage ? usageFrom(response.usage) : { ...EMPTY_USAGE }
      }
    },

    async *stream(request: ProviderRequest) {
      const idle = new AbortController()
      const signal = combineSignal(request.signal, idle)
      let idleTimer: ReturnType<typeof setTimeout> | undefined
      let idleTimedOut = false
      const idleMessage = `流式响应长时间无数据（>${Math.round(IDLE_TIMEOUT_MS / 1000)}s），已中止本次请求`

      const clearIdleTimer = () => {
        if (idleTimer !== undefined) {
          clearTimeout(idleTimer)
          idleTimer = undefined
        }
      }
      const armIdleTimer = () => {
        clearIdleTimer()
        idleTimer = setTimeout(() => {
          idleTimedOut = true
          try { idle.abort() } catch { /* ignore */ }
        }, IDLE_TIMEOUT_MS)
        // Do not keep the process alive just for the watchdog timer.
        ;(idleTimer as any)?.unref?.()
      }

      try {
        armIdleTimer()
        const response = await client.chat.completions.create({
          model: request.model || config.model,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.prompt }
          ],
          temperature: request.temperature ?? config.temperature,
          max_tokens: request.maxOutputTokens ?? config.maxOutputTokens,
          stream: true,
          stream_options: { include_usage: true }
        } as any, { signal, timeout: REQUEST_TIMEOUT_MS }) as any

        armIdleTimer()
        for await (const part of response) {
          if (idleTimedOut) throw new Error(idleMessage)
          // Any chunk proves the connection is alive, even if it carries no content/usage.
          armIdleTimer()
          yield {
            content: String(part.choices?.[0]?.delta?.content || ''),
            usage: part.usage ? usageFrom(part.usage) : undefined
          }
        }
        if (idleTimedOut) throw new Error(idleMessage)
      } catch (error) {
        if (idleTimedOut) throw new Error(idleMessage)
        throw error
      } finally {
        clearIdleTimer()
      }
    }
  }
}
