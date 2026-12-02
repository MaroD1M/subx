import { EMPTY_USAGE, type BoundTranslationProvider, type ProviderRequest, type ProviderRuntimeConfig, type ProviderUsage } from './types'

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta'
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000
const LIST_TIMEOUT_MS = 30 * 1000

function baseUrl(config: ProviderRuntimeConfig) {
  return (config.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '')
}

function combineSignals(signal: AbortSignal | undefined, timeout: AbortSignal): AbortSignal {
  if (!signal) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout])
  return timeout
}

function modelName(model: string) {
  return String(model || '').replace(/^models\//, '')
}

function usageFrom(raw: any): ProviderUsage {
  const prompt = Number(raw?.promptTokenCount || 0)
  const completion = Number(raw?.candidatesTokenCount || 0)
  return {
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: Number(raw?.totalTokenCount || prompt + completion)
  }
}

async function parseError(response: Response, apiKey: string): Promise<never> {
  let text = await response.text().catch(() => '')
  if (apiKey) text = text.split(apiKey).join('***')
  throw new Error(`Gemini 请求失败 (${response.status}): ${text.slice(0, 500)}`)
}

export function createGeminiProvider(config: ProviderRuntimeConfig): BoundTranslationProvider {
  const root = baseUrl(config)

  return {
    type: 'gemini',
    supportsStreaming: false,

    async listModels() {
      const response = await fetch(`${root}/models`, {
        headers: { 'x-goog-api-key': config.apiKey },
        signal: AbortSignal.timeout(LIST_TIMEOUT_MS)
      })
      if (!response.ok) return []
      const data = await response.json() as any
      return Array.isArray(data?.models)
        ? data.models
            .filter((model: any) => Array.isArray(model.supportedGenerationMethods) && model.supportedGenerationMethods.includes('generateContent'))
            .map((model: any) => ({ id: String(model.name || '').replace(/^models\//, ''), owned_by: 'google' }))
        : []
    },

    async complete(request: ProviderRequest) {
      const model = modelName(request.model || config.model)
      const response = await fetch(`${root}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': config.apiKey
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: request.system }] },
          contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
          generationConfig: {
            temperature: request.temperature ?? config.temperature,
            maxOutputTokens: request.maxOutputTokens ?? config.maxOutputTokens
          }
        }),
        signal: combineSignals(request.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS))
      })
      if (!response.ok) await parseError(response, config.apiKey)
      const data = await response.json() as any
      const parts = data?.candidates?.[0]?.content?.parts
      const content = Array.isArray(parts) ? parts.map((part: any) => String(part.text || '')).join('') : ''
      return {
        content,
        usage: data?.usageMetadata ? usageFrom(data.usageMetadata) : { ...EMPTY_USAGE }
      }
    }
  }
}
