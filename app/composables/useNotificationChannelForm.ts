import { computed, reactive, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { NotificationChannel, NotificationChannelType } from '~~/types'
import { DEFAULT_NOTIFICATION_EVENT_KEYS } from '~~/shared/notificationEvents'

interface NotificationChannelFormToast {
  add: (options: Record<string, any>) => void
}

interface NotificationTemplateEditorDependencies {
  templateVariableSearch?: Ref<string>
  templateVariableTarget?: Ref<string>
  resetNotificationTemplateCarets: () => void
}

export interface UseNotificationChannelFormOptions {
  refreshChannels: () => Promise<unknown>
  refreshDeliveries: () => Promise<unknown>
  toast: NotificationChannelFormToast
  requestConfirm: (title: string, message: string, action: () => Promise<unknown>) => void
  proxyTestEndpoint: string
  notificationTemplateEditor: () => NotificationTemplateEditorDependencies
}

export function useNotificationChannelForm(options: UseNotificationChannelFormOptions) {
  const channelModalOpen = ref(false)
  const savingChannel = ref(false)
  const testingChannelId = ref(0)
  const testingChannelProxy = ref(false)
  const channelForm = reactive<any>({ id: null, type: 'telegram' as NotificationChannelType, name: '', enabled: true, config: { events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }, headersText: '' })
  const secretPlaceholder = computed(() => channelForm.id ? '已设置，留空不修改' : '')

  function defaultChannelConfig(type: NotificationChannelType) {
    if (type === 'telegram') return { botToken: '', chatId: '', proxyUrl: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
    if (type === 'smtp') return { host: '', port: 587, secure: false, user: '', password: '', from: '', to: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
    if (type === 'webhook') return { url: '', method: 'POST', headers: {}, secret: '', proxyUrl: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
    if (type === 'discord') return { url: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
    if (type === 'matrix') return { homeserverUrl: '', roomId: '', accessToken: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
    if (type === 'wecom') return { url: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
    return { url: 'https://ntfy.sh', topic: '', token: '', priority: 3, proxyUrl: '', events: [...DEFAULT_NOTIFICATION_EVENT_KEYS], titleTemplate: '', bodyTemplate: '', webhookPayloadTemplate: '', format: 'text' }
  }

  function channelTypeLabel(type: string) {
    return ({ telegram: 'Telegram', smtp: '邮件', webhook: 'Webhook', ntfy: 'ntfy', discord: 'Discord', matrix: 'Matrix', wecom: '企业微信' } as Record<string, string>)[type] || type
  }

  function openChannelModal(channel?: NotificationChannel) {
    if (channel) {
      channelForm.id = channel.id
      channelForm.type = channel.type
      channelForm.name = channel.name
      channelForm.enabled = channel.enabled
      channelForm.config = { ...defaultChannelConfig(channel.type), ...channel.config, events: [...(channel.config.events || DEFAULT_NOTIFICATION_EVENT_KEYS)] }
      channelForm.headersText = channel.config.headers && typeof channel.config.headers === 'object'
        ? (Object.keys(channel.config.headers).length ? JSON.stringify(channel.config.headers, null, 2) : '')
        : ''
    } else {
      channelForm.id = null
      channelForm.type = 'telegram'
      channelForm.name = 'Telegram'
      channelForm.enabled = true
      channelForm.config = defaultChannelConfig('telegram')
      channelForm.headersText = ''
    }
    const editor = options.notificationTemplateEditor()
    if (editor.templateVariableSearch) editor.templateVariableSearch.value = ''
    editor.resetNotificationTemplateCarets()
    channelModalOpen.value = true
  }

  watch(() => channelForm.type, (type, old) => {
    const editor = options.notificationTemplateEditor()
    if (type !== 'webhook' && editor.templateVariableTarget?.value === 'webhook') editor.templateVariableTarget.value = 'body'
    if (type !== old && !channelForm.id) {
      channelForm.name = channelTypeLabel(type)
      channelForm.config = defaultChannelConfig(type)
      channelForm.headersText = ''
      editor.resetNotificationTemplateCarets()
    }
  })

  async function saveChannel() {
    savingChannel.value = true
    try {
      const config = { ...channelForm.config }
      if (channelForm.type === 'webhook') {
        config.headers = channelForm.headersText.trim() ? JSON.parse(channelForm.headersText) : {}
      }
      const body = { type: channelForm.type, name: channelForm.name, enabled: channelForm.enabled, config }
      if (channelForm.id) await $fetch(`/api/notification-channels/${channelForm.id}`, { method: 'PATCH', body })
      else await $fetch('/api/notification-channels', { method: 'POST', body })
      channelModalOpen.value = false
      await options.refreshChannels()
      options.toast.add({ title: '保存成功', description: '通知渠道已保存', color: 'success' })
    } catch (e: any) {
      options.toast.add({ title: '保存失败', description: e?.data?.message || e?.message || 'JSON 或配置不合法', color: 'error' })
    } finally {
      savingChannel.value = false
    }
  }

  async function testChannelProxy() {
    testingChannelProxy.value = true
    try {
      const result = await $fetch<{ ok: boolean, status: number, latencyMs: number, proxy: string }>(options.proxyTestEndpoint, {
        method: 'POST',
        body: { proxyUrl: String(channelForm.config.proxyUrl || '').trim() }
      })
      const via = result.proxy ? `代理 ${result.proxy}` : '直连（未配置代理）'
      options.toast.add({
        title: result.ok ? '代理可用' : '代理已连通，但目标返回异常',
        description: `${via} · HTTP ${result.status} · ${result.latencyMs}ms`,
        color: result.ok ? 'success' : 'warning'
      })
    } catch (e: any) {
      options.toast.add({ title: '代理测试失败', description: e?.data?.message || e?.message || '无法连接代理', color: 'error' })
    } finally {
      testingChannelProxy.value = false
    }
  }

  async function testChannel(channel: NotificationChannel) {
    testingChannelId.value = channel.id
    try {
      const result = await $fetch<{ ok: boolean, error?: string }>(`/api/notification-channels/${channel.id}/test`, { method: 'POST' })
      if (result.ok) options.toast.add({ title: '发送成功', description: '测试通知已发送', color: 'success' })
      else options.toast.add({ title: '发送失败', description: result.error || '请检查配置', color: 'error' })
      await options.refreshDeliveries()
    } catch (e: any) {
      options.toast.add({ title: '发送失败', description: e?.data?.message || e?.message || '无法发送测试通知', color: 'error' })
    } finally {
      testingChannelId.value = 0
    }
  }

  function removeChannel(channel: NotificationChannel) {
    options.requestConfirm('删除通知渠道', `确定删除「${channel.name}」？历史投递记录会保留。`, async () => {
      await $fetch(`/api/notification-channels/${channel.id}`, { method: 'DELETE' })
      await options.refreshChannels()
      options.toast.add({ title: '已删除', description: '通知渠道已删除', color: 'success' })
    })
  }

  return {
    channelModalOpen,
    savingChannel,
    testingChannelId,
    testingChannelProxy,
    channelForm,
    secretPlaceholder,
    defaultChannelConfig,
    channelTypeLabel,
    openChannelModal,
    saveChannel,
    testChannelProxy,
    testChannel,
    removeChannel
  }
}
