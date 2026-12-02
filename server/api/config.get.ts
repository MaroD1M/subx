import { ConfigService, maskSecret } from '../utils/config'

export default defineEventHandler(async () => {
    const config = await ConfigService.getConfig()
    const failedKeys = new Set(Array.isArray(config.secretDecryptErrors) ? config.secretDecryptErrors : [])

    return {
        ...config,
        apiKey: maskSecret(config.apiKey, failedKeys.has('apiKey')),
        asrApiKey: maskSecret(config.asrApiKey, failedKeys.has('asrApiKey')),
        asrCloudApiKey: maskSecret(config.asrCloudApiKey, failedKeys.has('asrCloudApiKey')),
        fallbackApiKey: maskSecret(config.fallbackApiKey, failedKeys.has('fallbackApiKey')),
        integrationWebhookToken: maskSecret(config.integrationWebhookToken, failedKeys.has('integrationWebhookToken')),
        ocrApiKey: maskSecret(config.ocrApiKey, failedKeys.has('ocrApiKey')),
        metadataApiKey: maskSecret(config.metadataApiKey, failedKeys.has('metadataApiKey')),
        secretDecryptErrors: [...failedKeys]
    }
})
