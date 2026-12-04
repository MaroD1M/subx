import { describe, expect, it } from 'vitest'
import { isActiveTaskStatus } from '../../shared/taskStatus'

const CHECK_COUNT = 100_000
const BUDGET_MS = 1000

const statuses = [
  'queued',
  'retrying',
  'probing',
  'extracting',
  'extracting_audio',
  'transcribing',
  'ocr',
  'parsing',
  'translating',
  'exporting',
  'done',
  'review',
  'error',
  'cancelled',
  'unknown'
]

const expected = new Map<string, boolean>([
  ['queued', true],
  ['retrying', true],
  ['probing', true],
  ['extracting', true],
  ['extracting_audio', true],
  ['transcribing', true],
  ['ocr', true],
  ['parsing', true],
  ['translating', true],
  ['exporting', true],
  ['done', false],
  ['review', false],
  ['error', false],
  ['cancelled', false],
  ['unknown', false]
])

describe('task status performance baseline', () => {
  it('checks 100k active task statuses within the baseline budget', () => {
    let activeCount = 0
    let mismatches = 0

    const started = performance.now()
    for (let index = 0; index < CHECK_COUNT; index += 1) {
      const status = statuses[index % statuses.length]!
      const result = isActiveTaskStatus(status)
      if (result !== expected.get(status)) mismatches += 1
      if (result) activeCount += 1
    }
    const elapsed = performance.now() - started
    console.info(`[perf] isActiveTaskStatus ${CHECK_COUNT} checks: ${elapsed.toFixed(1)} ms`)

    expect(mismatches).toBe(0)
    expect(activeCount).toBeGreaterThan(0)
    expect(elapsed).toBeLessThan(BUDGET_MS)
  })
})
