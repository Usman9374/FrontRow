/** Convert an Oracle Date/Timestamp or epoch ms into ISO 8601 UTC ending in `Z`. */
export function toIsoUtc(d: Date | string | number | null | undefined): string | null {
  if (d === null || d === undefined) return null
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

export function requireIsoUtc(d: Date | string | number): string {
  const iso = toIsoUtc(d)
  if (!iso) throw new Error('Invalid date value')
  return iso
}

/**
 * Pakistan Standard Time (Asia/Karachi, UTC+05:00) calendar day string `yyyy-mm-dd`.
 */
export function karachiDayKey(input: Date | number | string = Date.now()): string {
  const ms = input instanceof Date ? input.getTime() : typeof input === 'string' ? Date.parse(input) : input
  const pkt = new Date(ms + 5 * 3_600_000)
  const y = pkt.getUTCFullYear()
  const m = String(pkt.getUTCMonth() + 1).padStart(2, '0')
  const d = String(pkt.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addKarachiDays(dayStr: string, deltaDays: number): string {
  const [y, m, d] = dayStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** Start/end UTC Date bounds for a Pakistan calendar day `yyyy-mm-dd`. */
export function karachiDayBounds(dayStr: string): { start: Date; end: Date } {
  return {
    start: new Date(`${dayStr}T00:00:00.000+05:00`),
    end: new Date(`${dayStr}T23:59:59.999+05:00`),
  }
}
