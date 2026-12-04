import { apiError } from '../utils/apiError'
import { ConfigService } from '../utils/config'
import { logger } from '../utils/logger'
import { createProvider, normalizeProviderType } from '../utils/providers/registry'

export default defineEventHandler(async (event) => {
    const body = await readBody(event)
    let apiKey = String(body?.apiKey || '').trim()
    let baseURL = String(body?.baseURL || body?.baseUrl || '').trim()
    let providerType = normalizeProviderType(body?.providerType)
    const usingSavedKey = apiKey.includes('*')

    if (usingSavedKey) {
        const config = await ConfigService.getConfig()
        apiKey = config.apiKey
        providerType = normalizeProviderType((config as any).providerType)
        // 使用服务端保存的密钥时必须固定服务端地址，避免把真实 Key 发往调用者指定地址。
        baseURL = config.apiBaseUrl
    }

    if (!apiKey || !baseURL) {
        throw apiError(400, 'API 密钥和 URL 不能为空')
    }

    logger.info({ providerType, usingSavedKey }, 'model list request')

    try {
        const provider = createProvider({
            type: providerType,
            apiKey,
            baseUrl: baseURL,
            model: '',
            sessionId: 'subx-models'
        })
        const models = await provider.listModels()
        logger.info({ providerType, count: models.length }, 'model list fetched')
        return { models }
    } catch (e: any) {
        logger.error({
            providerType,
            status: e?.response?.status,
            statusCode: e?.status,
            responseData: e?.response?.data,
            err: { message: e?.message }
        }, 'model list request failed')
        throw apiError(e.status || 502, e.message || '无法连接到模型服务')
    }
})
