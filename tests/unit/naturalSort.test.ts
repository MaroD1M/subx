import { describe, expect, it } from 'vitest'
import { naturalCompare } from '../../shared/naturalSort'

describe('natural sorting', () => {
  it('orders numbered seasons and episodes numerically', () => {
    expect(['Season 10', 'Season 1', 'Season 2'].sort(naturalCompare)).toEqual([
      'Season 1',
      'Season 2',
      'Season 10'
    ])
    expect(['S01E10', 'S01E2', 'S01E1'].sort(naturalCompare)).toEqual([
      'S01E1',
      'S01E2',
      'S01E10'
    ])
  })

  it('keeps non-numeric names deterministic', () => {
    expect(['b.mkv', 'a.mkv'].sort(naturalCompare)).toEqual(['a.mkv', 'b.mkv'])
  })
})
