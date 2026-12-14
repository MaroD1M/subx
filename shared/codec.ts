export function isBitmapCodec(codec: string) {
  return ['hdmv_pgs_subtitle', 'pgssub', 'dvd_subtitle', 'dvdsub', 'dvb_subtitle', 'xsub'].includes(String(codec || '').toLowerCase())
}

export function shortCodec(codec: string) {
  const value = String(codec || 'unknown').toLowerCase()
  if (value === 'hdmv_pgs_subtitle' || value === 'pgssub') return 'PGS'
  if (value.includes('dvd') || value === 'vobsub') return 'VobSub'
  if (value === 'subrip') return 'subrip'
  if (value === 'webvtt') return 'vtt'
  return value.length > 8 ? `${value.slice(0, 8)}…` : value
}
