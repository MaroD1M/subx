import { beforeAll, describe, expect, it, vi } from 'vitest'

let spec: any

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (handler: any) => handler)
  const handler = (await import('../../api/openapi.json.get')).default as any
  spec = await handler({})
})

describe('OpenAPI paths', () => {
  it('documents resume as a general paused-task resume', () => {
    const summary = String(spec.paths['/api/tasks/{id}/resume'].post.summary)
    expect(summary).toContain('恢复已暂停任务')
    expect(summary).toContain('通用')
    expect(summary).not.toBe('继续 ASR 任务')
  })

  it('documents review retranslate, A/B and discard endpoints', () => {
    expect(spec.paths['/api/tasks/{id}/review-retranslate']?.post?.responses).toHaveProperty('202')
    expect(spec.paths['/api/tasks/{id}/review-retranslate'].post.requestBody.content['application/json'].schema.properties).toHaveProperty('subtitleIds')
    expect(spec.paths['/api/tasks/{id}/ab']?.post?.responses).toHaveProperty('202')
    expect(spec.paths['/api/tasks/{id}/ab'].post.requestBody.content['application/json'].schema.properties).toHaveProperty('source')
    expect(spec.paths['/api/tasks/{id}/review-discard']?.post?.responses).toHaveProperty('200')
  })
})
