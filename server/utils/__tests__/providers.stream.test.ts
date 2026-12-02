import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }))

vi.mock('openai', () => {
  class OpenAI {
    chat = { completions: { create: createMock } }
    constructor(_options: unknown) {}
  }
  return { default: OpenAI }
})

import { createOpenAIProvider } from '../providers/openai'

function createProvider() {
  return createOpenAIProvider({ type: 'openai-compatible', apiKey: 'test-key', model: 'test-model' })
}

async function collect(provider: ReturnType<typeof createProvider>) {
  const events: Array<{ content: string }> = []
  for await (const event of provider.stream!({ system: 'system', prompt: 'prompt' })) {
    events.push(event as { content: string })
  }
  return events
}

describe('OpenAI streaming idle watchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    createMock.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('aborts when no chunk arrives for 45 seconds', async () => {
    let aborted = false
    createMock.mockImplementation(async (_body: any, options: any) => {
      const signal = options.signal as AbortSignal
      signal.addEventListener('abort', () => { aborted = true }, { once: true })
      return {
        [Symbol.asyncIterator]() {
          return {
            next: () => new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
            }),
            return: async () => ({ done: true, value: undefined })
          }
        }
      }
    })

    const pending = collect(createProvider())
    const expectation = expect(pending).rejects.toThrow(/45s/)
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBeGreaterThan(0)

    await vi.advanceTimersByTimeAsync(45_000)
    await expectation
    expect(aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('resets the watchdog when chunks arrive and clears the timer on completion', async () => {
    const chunks = ['A', 'B']
    createMock.mockImplementation(async (_body: any, options: any) => {
      const signal = options.signal as AbortSignal
      let index = 0
      return {
        [Symbol.asyncIterator]() {
          return {
            next: () => new Promise((resolve, reject) => {
              if (signal.aborted) {
                reject(new Error('aborted'))
                return
              }
              if (index >= chunks.length) {
                resolve({ done: true, value: undefined })
                return
              }
              const content = chunks[index++]
              const abort = () => reject(new Error('aborted'))
              signal.addEventListener('abort', abort, { once: true })
              setTimeout(() => {
                signal.removeEventListener('abort', abort)
                resolve({ done: false, value: { choices: [{ delta: { content } }] } })
              }, 40_000)
            }),
            return: async () => ({ done: true, value: undefined })
          }
        }
      }
    })

    const pending = collect(createProvider())
    await vi.advanceTimersByTimeAsync(40_000)
    await vi.advanceTimersByTimeAsync(40_000)

    await expect(pending).resolves.toEqual([
      { content: 'A', usage: undefined },
      { content: 'B', usage: undefined }
    ])
    expect(vi.getTimerCount()).toBe(0)
  })
})
