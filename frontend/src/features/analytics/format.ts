/** "2026-12-04" → "4 Dec" (the day is a local calendar day, not UTC). */
export function shortDay(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-PK', { day: 'numeric', month: 'short' })
}

const compact = new Intl.NumberFormat('en-PK', { notation: 'compact', maximumFractionDigits: 1 })

/** Paisa → "Rs 1.2M" for chart axes. */
export const compactRs = (paisa: number) => 'Rs ' + compact.format(paisa / 100)
export const compactN = (n: number) => compact.format(n)

/** Distinct line colours for multi-event charts (brand first, then tier hues). */
export const SERIES = [
  'var(--brand)',
  'var(--tier-premium)',
  'var(--tier-standard)',
  'var(--tier-vip)',
  'var(--tier-general)',
  'var(--tier-enclosure)',
]
