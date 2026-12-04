import { computed, nextTick, reactive, ref } from 'vue'
import { NOTIFICATION_TEMPLATE_VARIABLE_DEFINITIONS } from '~~/shared/notificationEvents'
import {
  NOTIFICATION_TEMPLATE_EXAMPLE_EVENTS,
  getNotificationTemplateExampleEvent,
  insertNotificationTemplateToken,
  renderNotificationJsonTemplate,
  renderNotificationTemplate
} from '~~/shared/notificationTemplates'

export type NotificationTemplateTarget = 'title' | 'body' | 'webhook'

export interface NotificationTemplateEditorForm {
  id?: number | null
  type: string
  config: {
    titleTemplate?: string
    bodyTemplate?: string
    webhookPayloadTemplate?: string
    [key: string]: any
  }
}

const notificationTemplateCategoryLabels: Record<string, string> = {
  event: '事件与系统',
  task: '任务',
  batch: '批次',
  watch: '目录监控',
  glossary: '术语库'
}

export function useNotificationTemplateEditor(channelForm: NotificationTemplateEditorForm) {
  const templateVariableTarget = ref<NotificationTemplateTarget>('body')
  const templateVariableSearch = ref('')
  const templatePreviewEvent = ref('task_done')
  const templateCaret = reactive<Record<NotificationTemplateTarget, { start: number, end: number }>>({
    title: { start: 0, end: 0 },
    body: { start: 0, end: 0 },
    webhook: { start: 0, end: 0 }
  })
  const templateVariableTargetOptions = computed(() => [
    { label: '插入标题', value: 'title' },
    { label: '插入正文', value: 'body' },
    ...(channelForm.type === 'webhook' ? [{ label: '插入 Webhook JSON', value: 'webhook' }] : [])
  ])
  const templatePreviewEventOptions = computed(() => NOTIFICATION_TEMPLATE_EXAMPLE_EVENTS.map(event => ({ label: event.label, value: event.key })))
  const notificationTemplateTargetLabel = computed(() => ({
    title: '标题',
    body: '正文',
    webhook: 'Webhook JSON'
  } as Record<NotificationTemplateTarget, string>)[templateVariableTarget.value])
  const hasCustomNotificationTemplate = computed(() => Boolean(
    String(channelForm.config.titleTemplate || '').trim()
    || String(channelForm.config.bodyTemplate || '').trim()
    || (channelForm.type === 'webhook' && String(channelForm.config.webhookPayloadTemplate || '').trim())
  ))
  const templatePreviewContext = computed(() => getNotificationTemplateExampleEvent(templatePreviewEvent.value).context)
  const templatePreview = computed(() => {
    const context = templatePreviewContext.value
    return {
      title: renderNotificationTemplate(String(channelForm.config.titleTemplate || ''), context, String(context.title || '')),
      body: renderNotificationTemplate(String(channelForm.config.bodyTemplate || ''), context, String(context.body || ''))
    }
  })
  const templatePreviewWebhook = computed<{ text: string, error: string }>(() => {
    const context = templatePreviewContext.value
    const template = String(channelForm.config.webhookPayloadTemplate || '').trim()
    if (!template) {
      return {
        text: JSON.stringify({
          event: context.event,
          title: templatePreview.value.title,
          body: templatePreview.value.body,
          timestamp: context.timestamp,
          payload: context
        }, null, 2),
        error: ''
      }
    }
    try {
      return { text: JSON.stringify(renderNotificationJsonTemplate(template, context), null, 2), error: '' }
    } catch (error: any) {
      return { text: '', error: String(error?.message || error || 'JSON 解析失败') }
    }
  })
  const notificationTemplateVariableGroups = computed(() => {
    const keyword = templateVariableSearch.value.trim().toLowerCase()
    const groups = new Map<string, { category: string, label: string, variables: typeof NOTIFICATION_TEMPLATE_VARIABLE_DEFINITIONS }>()
    for (const variable of NOTIFICATION_TEMPLATE_VARIABLE_DEFINITIONS) {
      if (keyword && !`${variable.key} ${variable.label} ${variable.description} ${variable.example}`.toLowerCase().includes(keyword)) continue
      let group = groups.get(variable.category)
      if (!group) {
        group = {
          category: variable.category,
          label: notificationTemplateCategoryLabels[variable.category] || variable.category,
          variables: []
        }
        groups.set(variable.category, group)
      }
      group.variables.push(variable)
    }
    return Array.from(groups.values())
  })
  function notificationTemplateToken(key: string) {
    return `{{${key}}}`
  }

  function notificationTemplateFieldId(target: NotificationTemplateTarget) {
    if (target === 'title') return 'notification-template-title'
    if (target === 'webhook') return 'notification-template-webhook'
    return 'notification-template-body'
  }

  function notificationTemplateFieldValue(target: NotificationTemplateTarget) {
    if (target === 'title') return String(channelForm.config.titleTemplate || '')
    if (target === 'webhook') return String(channelForm.config.webhookPayloadTemplate || '')
    return String(channelForm.config.bodyTemplate || '')
  }

  function rememberNotificationTemplateCaret(target: NotificationTemplateTarget, event: Event) {
    const element = event.target as HTMLInputElement | HTMLTextAreaElement | null
    const start = element?.selectionStart
    const end = element?.selectionEnd
    if (start == null) return
    templateCaret[target] = { start, end: end ?? start }
  }

  function insertNotificationTemplateVariable(key: string) {
    const token = notificationTemplateToken(key)
    const target = templateVariableTarget.value
    const fieldId = notificationTemplateFieldId(target)
    const current = notificationTemplateFieldValue(target)
    const element = document.getElementById(fieldId) as HTMLInputElement | HTMLTextAreaElement | null
    const focused = element && document.activeElement === element
    const stored = templateCaret[target]
    const start = focused && element.selectionStart != null ? element.selectionStart : stored.start
    const end = focused && element.selectionEnd != null ? element.selectionEnd : stored.end
    const insertion = insertNotificationTemplateToken(current, token, start, end)
    if (target === 'title') channelForm.config.titleTemplate = insertion.text
    else if (target === 'webhook') channelForm.config.webhookPayloadTemplate = insertion.text
    else channelForm.config.bodyTemplate = insertion.text
    templateCaret[target] = { start: insertion.caret, end: insertion.caret }
    nextTick(() => {
      const nextElement = document.getElementById(fieldId) as HTMLInputElement | HTMLTextAreaElement | null
      nextElement?.focus()
      nextElement?.setSelectionRange(insertion.caret, insertion.caret)
    })
  }

  function clearNotificationTemplateField(target: NotificationTemplateTarget) {
    if (target === 'title') channelForm.config.titleTemplate = ''
    else if (target === 'webhook') channelForm.config.webhookPayloadTemplate = ''
    else channelForm.config.bodyTemplate = ''
    templateCaret[target] = { start: 0, end: 0 }
  }

  function resetNotificationTemplateCarets() {
    for (const target of ['title', 'body', 'webhook'] as NotificationTemplateTarget[]) {
      const length = notificationTemplateFieldValue(target).length
      templateCaret[target] = { start: length, end: length }
    }
  }

  return {
    templateVariableTarget,
    templateVariableSearch,
    templatePreviewEvent,
    templateCaret,
    templateVariableTargetOptions,
    templatePreviewEventOptions,
    notificationTemplateTargetLabel,
    hasCustomNotificationTemplate,
    templatePreview,
    templatePreviewWebhook,
    notificationTemplateVariableGroups,
    notificationTemplateToken,
    rememberNotificationTemplateCaret,
    insertNotificationTemplateVariable,
    clearNotificationTemplateField,
    resetNotificationTemplateCarets
  }
}
