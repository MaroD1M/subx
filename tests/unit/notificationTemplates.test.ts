import { describe, expect, it } from 'vitest'
import {
  NOTIFICATION_COMMON_TEMPLATE_VARIABLE_KEYS,
  NOTIFICATION_TEMPLATE_EXAMPLE_EVENTS,
  getNotificationTemplateExampleEvent,
  insertNotificationTemplateToken,
  renderNotificationJsonTemplate,
  renderNotificationTemplate
} from '../../shared/notificationTemplates'
import { NOTIFICATION_TEMPLATE_VARIABLE_DEFINITIONS } from '../../shared/notificationEvents'

describe('shared notification templates', () => {
  it('renders dotted variables and leaves missing variables empty', () => {
    const context = { task: { fileName: 'Demo.mkv', progress: 100 }, event: 'task_done' }
    expect(renderNotificationTemplate('{{task.fileName}} · {{task.progress}} · {{event}}', context)).toBe('Demo.mkv · 100 · task_done')
    expect(renderNotificationTemplate('{{task.fileName}} · {{task.error}}', context)).toBe('Demo.mkv · ')
    expect(renderNotificationTemplate('{{missing.value}}', context)).toBe('')
    expect(renderNotificationTemplate('', context, 'fallback')).toBe('fallback')
    expect(renderNotificationTemplate('   ', context, 'fallback')).toBe('fallback')
  })

  it('renders JSON templates with escaped string values and native numbers', () => {
    const context = { task: { fileName: 'A "quoted" file.mkv', progress: 100 }, event: 'task_done' }
    const payload = renderNotificationJsonTemplate(
      '{"file":"{{task.fileName}}","progress":{{task.progress}},"event":"{{event}}"}',
      context
    )
    expect(payload).toEqual({ file: 'A "quoted" file.mkv', progress: 100, event: 'task_done' })
    expect(renderNotificationJsonTemplate('   ', context)).toBeNull()
  })

  it('throws for invalid JSON templates so callers can fall back safely', () => {
    expect(() => renderNotificationJsonTemplate('{"file": "{{task.fileName}}"', { task: { fileName: 'Demo.mkv' } }))
      .toThrow(SyntaxError)
  })

  it('inserts tokens at a caret or replaces the current selection', () => {
    expect(insertNotificationTemplateToken('Hello world', '{{event}}', 6, 6)).toEqual({
      text: 'Hello {{event}}world',
      caret: 15
    })
    expect(insertNotificationTemplateToken('Hello world', '{{event}}', 6, 11)).toEqual({
      text: 'Hello {{event}}',
      caret: 15
    })
    expect(insertNotificationTemplateToken('abc', '{{event}}')).toEqual({
      text: 'abc{{event}}',
      caret: 12
    })
  })

  it('provides preview examples for task, batch, watch, glossary and system events', () => {
    const keys = NOTIFICATION_TEMPLATE_EXAMPLE_EVENTS.map(event => event.key)
    expect(keys).toEqual(expect.arrayContaining(['task_done', 'task_error', 'batch_completed', 'watch_error', 'glossary_imported', 'test']))

    const taskDone = getNotificationTemplateExampleEvent('task_done').context
    expect(taskDone.task.fileName).toBeTruthy()
    expect(taskDone.task.statusLabel).toBe('已完成')
    expect(taskDone.task.error).toBe('')
    expect(taskDone.batch).toBeNull()
    expect(renderNotificationTemplate('{{batch.name}}', taskDone)).toBe('')

    const batch = getNotificationTemplateExampleEvent('batch_completed').context
    expect(batch.batch.name).toBe('秋季新番')
    expect(batch.batch.completedCount).toBe(12)

    const watch = getNotificationTemplateExampleEvent('watch_error').context
    expect(watch.watch.folderName).toBe('新番下载')

    const glossary = getNotificationTemplateExampleEvent('glossary_imported').context
    expect(glossary.glossary.scopeKey).toBe('demo-show')

    expect(getNotificationTemplateExampleEvent('unknown').key).toBe('test')
  })

  it('documents every common quick-insert variable', () => {
    const keys = new Set(NOTIFICATION_TEMPLATE_VARIABLE_DEFINITIONS.map(variable => variable.key))
    for (const key of NOTIFICATION_COMMON_TEMPLATE_VARIABLE_KEYS) {
      expect(keys.has(key)).toBe(true)
    }
  })
})
