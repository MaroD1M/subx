const collator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base'
})

export function naturalCompare(left: unknown, right: unknown): number {
  return collator.compare(String(left ?? ''), String(right ?? ''))
}

export function naturalComparePath(left: unknown, right: unknown): number {
  return naturalCompare(left, right)
}
