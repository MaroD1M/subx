export interface BrandMarkBar {
  x: number
  y: number
  width: number
  height: number
  rx: number
  opacity: number
}

export const BRAND_MARK_BARS: readonly BrandMarkBar[] = [
  { x: 14, y: 17, width: 36, height: 6, rx: 3, opacity: 0.96 },
  { x: 14, y: 29, width: 28, height: 6, rx: 3, opacity: 0.82 },
  { x: 14, y: 41, width: 18, height: 6, rx: 3, opacity: 0.62 }
]

export function buildBrandMarkSvg(color: string, label = 'SubX') {
  const fill = /^#[0-9a-f]{6}$/i.test(color) ? color : '#0f766e'
  const bars = BRAND_MARK_BARS.map(bar => (
    `<rect x="${bar.x}" y="${bar.y}" width="${bar.width}" height="${bar.height}" rx="${bar.rx}" fill="#ffffff" opacity="${bar.opacity}"/>`
  )).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="${label}"><rect width="64" height="64" rx="16" fill="${fill}"/>${bars}</svg>`
}

export function buildBrandMarkDataUrl(color: string, label = 'SubX') {
  return `data:image/svg+xml,${encodeURIComponent(buildBrandMarkSvg(color, label))}`
}
