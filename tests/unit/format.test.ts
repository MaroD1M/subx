import { describe, expect, it } from 'vitest'
import { formatStorageBytes } from '~~/shared/format'

describe('formatStorageBytes', () => {
  it('formats bytes across units', () => {
    expect(formatStorageBytes(0)).toBe('0 B')
    expect(formatStorageBytes(512)).toBe('512 B')
    expect(formatStorageBytes(1024)).toBe('1.0 KB')
    expect(formatStorageBytes(10 * 1024 * 1024)).toBe('10.0 MB')
    expect(formatStorageBytes(150 * 1024 * 1024 * 1024)).toBe('150 GB')
  })
})
