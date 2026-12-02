<template>
  <div class="space-y-4">
    <ClientOnly>
      <div v-if="isInsecure" class="app-info-warning flex items-start gap-3 p-3">
        <UIcon name="i-lucide-shield-alert" class="h-5 w-5 shrink-0 text-[var(--ui-warning)]" />
        <div class="space-y-1">
          <p class="text-xs font-semibold">连接不安全</p>
          <p class="text-xs leading-5">当前连接未启用 HTTPS，建议在生产环境开启 HTTPS。</p>
        </div>
      </div>
    </ClientOnly>

    <SettingsSection title="AI 连接">
      <template #actions>
        <UButton label="接口说明" color="neutral" variant="ghost" size="xs" icon="i-lucide-book-open" @click="emit('open-guide')" />
      </template>

      <div class="space-y-4">
        <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
          <UFormField label="接口密钥">
            <UInput :model-value="config.apiKey" type="password" placeholder="sk-..." icon="i-lucide-key" class="w-full" @update:model-value="patch('apiKey', $event)" @blur="emit('fetch-models')" />
          </UFormField>

          <UFormField label="Provider 类型">
            <USelect :model-value="config.providerType" :items="providerTypeItems" class="w-full" @update:model-value="patch('providerType', $event)" />
            <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">OpenAI 兼容覆盖 Ollama/LM Studio/vLLM；Anthropic Claude、Google Gemini 使用官方原生协议。</p>
          </UFormField>
        </div>

        <UFormField label="接口基础地址">
          <div class="space-y-1.5">
            <UInput :model-value="config.apiBaseUrl" placeholder="https://api.openai.com/v1" icon="i-lucide-globe" class="w-full" @update:model-value="patch('apiBaseUrl', $event)" @blur="emit('fetch-models')" />
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs leading-5 text-gray-500 dark:text-gray-400">
              <p>官方默认：<code class="break-all rounded bg-gray-100 px-1 py-0.5 text-[11px] text-gray-700 dark:bg-gray-800 dark:text-gray-200">{{ currentDefaultUrl || '-' }}</code></p>
              <UButton label="使用默认地址" size="xs" color="neutral" variant="soft" :disabled="!currentDefaultUrl || config.apiBaseUrl === currentDefaultUrl" @click="useDefaultUrl('apiBaseUrl')" />
            </div>
            <p v-if="isOpenAICompatible" class="text-xs leading-5 text-gray-500 dark:text-gray-400">Ollama 示例：<code class="break-all rounded bg-gray-100 px-1 py-0.5 text-[11px] text-gray-700 dark:bg-gray-800 dark:text-gray-200">http://127.0.0.1:11434/v1</code></p>
          </div>
        </UFormField>

        <UFormField label="默认模型">
          <div class="space-y-2">
            <div class="flex gap-2">
              <USelect v-if="modelItems.length && !useManualModelInput" :model-value="config.defaultModel" :items="modelItems" class="min-w-0 flex-1" @update:model-value="patch('defaultModel', $event)" />
              <UInput v-else :model-value="config.defaultModel" placeholder="例如 gpt-4o-mini" class="flex-1" @update:model-value="patch('defaultModel', $event)" />
              <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" size="sm" :loading="fetchingModels" title="获取模型列表" aria-label="获取模型列表" @click="emit('fetch-models')" />
            </div>
            <div class="app-field-row">
              <p class="text-xs font-medium text-gray-700 dark:text-gray-300">手动填写模型名称</p>
              <USwitch :model-value="useManualModelInput" aria-label="手动填写模型名称" @update:model-value="emit('update:useManualModelInput', $event)" />
            </div>
            <div v-if="fetchingModels" class="flex items-center gap-2 text-xs text-gray-500"><UIcon name="i-lucide-loader-2" class="h-3 w-3 animate-spin" />获取中...</div>
            <div v-else-if="modelError" class="text-xs text-[var(--ui-warning)]">{{ modelError }}</div>
            <div v-else-if="modelItems.length" class="text-xs text-[var(--ui-success)]">已加载 {{ modelItems.length }} 个可用模型</div>
          </div>
        </UFormField>
      </div>
    </SettingsSection>

    <div class="app-card p-4 sm:p-5">
      <div class="flex items-start justify-between gap-3">
        <button type="button" class="flex min-w-0 flex-1 items-start gap-2 text-left" :aria-expanded="fallbackExpanded" @click="fallbackExpanded = !fallbackExpanded">
          <UIcon :name="fallbackExpanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
          <div class="min-w-0 space-y-1">
            <p class="text-sm font-semibold text-gray-700 dark:text-gray-300">失败回退</p>
            <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">主供应商重试后仍失败时，用备用供应商补译。</p>
          </div>
        </button>
        <div class="flex shrink-0 items-center gap-2 pt-0.5">
          <span class="text-xs text-gray-600 dark:text-gray-400">启用备用供应商</span>
          <USwitch :model-value="config.fallbackProviderEnabled" aria-label="启用备用供应商" @update:model-value="patch('fallbackProviderEnabled', $event)" />
        </div>
      </div>

      <div v-if="fallbackExpanded" class="mt-3 border-t border-gray-100 pt-3 dark:border-gray-800">
        <div v-if="config.fallbackProviderEnabled" class="space-y-4">
          <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
            <UFormField label="Provider 类型">
              <USelect :model-value="config.fallbackProviderType" :items="providerTypeItems" class="w-full" @update:model-value="patch('fallbackProviderType', $event)" />
            </UFormField>

            <UFormField label="API Key">
              <UInput :model-value="config.fallbackApiKey" type="password" placeholder="sk-..." icon="i-lucide-key" class="w-full" @update:model-value="patch('fallbackApiKey', $event)" />
            </UFormField>
          </div>

          <UFormField label="接口基础地址">
            <div class="space-y-1.5">
              <UInput :model-value="config.fallbackApiBaseUrl" placeholder="http://127.0.0.1:11434/v1" icon="i-lucide-globe" class="w-full" @update:model-value="patch('fallbackApiBaseUrl', $event)" />
              <div v-if="fallbackDefaultUrl" class="flex flex-wrap items-center justify-between gap-2 text-xs leading-5 text-gray-500 dark:text-gray-400">
                <p>官方默认：<code class="break-all rounded bg-gray-100 px-1 py-0.5 text-[11px] text-gray-700 dark:bg-gray-800 dark:text-gray-200">{{ fallbackDefaultUrl }}</code></p>
                <UButton label="使用默认地址" size="xs" color="neutral" variant="soft" :disabled="config.fallbackApiBaseUrl === fallbackDefaultUrl" @click="useDefaultUrl('fallbackApiBaseUrl')" />
              </div>
              <p v-if="isFallbackOpenAICompatible" class="text-xs leading-5 text-gray-500 dark:text-gray-400">Ollama 示例：<code class="break-all rounded bg-gray-100 px-1 py-0.5 text-[11px] text-gray-700 dark:bg-gray-800 dark:text-gray-200">http://127.0.0.1:11434/v1</code></p>
            </div>
          </UFormField>

          <UFormField label="备用模型" required>
            <UInput :model-value="config.fallbackModel" placeholder="例如 qwen2.5:7b" class="w-full" @update:model-value="patch('fallbackModel', $event)" />
          </UFormField>

          <p class="text-xs leading-5 text-gray-500 dark:text-gray-400">API Key 会加密保存。</p>
        </div>
        <p v-else class="text-xs leading-5 text-gray-500 dark:text-gray-400">开启后可填写备用供应商配置。</p>
      </div>
    </div>

    <div class="app-info-info p-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="space-y-1">
          <p class="text-sm font-semibold">使用 NAS 本地模型</p>
          <p class="text-xs leading-5">通过 OpenAI 兼容地址接入本地模型，隐私优先且无 API 费用。</p>
        </div>
        <UButton label="查看本地模型接入" size="xs" color="primary" variant="soft" @click="emit('open-guide')" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

interface Props {
  config: Record<string, any>
  providerTypeItems: Array<{ label: string, value: string }>
  modelItems: Array<{ label: string, value: string }>
  useManualModelInput: boolean
  fetchingModels: boolean
  modelError: string
  isInsecure: boolean
  providerDefaultUrls?: Record<string, string>
}

const props = defineProps<Props>()

const fallbackExpanded = ref(false)
const currentDefaultUrl = computed(() => props.providerDefaultUrls?.[props.config.providerType] || '')
const fallbackDefaultUrl = computed(() => props.providerDefaultUrls?.[props.config.fallbackProviderType] || '')
const isOpenAICompatible = computed(() => props.config.providerType === 'openai-compatible')
const isFallbackOpenAICompatible = computed(() => props.config.fallbackProviderType === 'openai-compatible')

const emit = defineEmits<{
  'update:config': [patch: Record<string, any>]
  'update:useManualModelInput': [value: boolean]
  'fetch-models': []
  'open-guide': []
}>()

function patch(field: string, value: any) {
  emit('update:config', { [field]: value })
}

function useDefaultUrl(field: 'apiBaseUrl' | 'fallbackApiBaseUrl') {
  const url = field === 'apiBaseUrl' ? currentDefaultUrl.value : fallbackDefaultUrl.value
  if (!url) return
  patch(field, url)
  if (field === 'apiBaseUrl') emit('fetch-models')
}
</script>
