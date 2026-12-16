import { useMemo } from 'react'
import { useRovingFocus } from './useRovingFocus'

export interface DateStripDay {
  /** yyyy-mm-dd, local. */
  key: string
  date: Date
  isToday: boolean
  /** How many events fall on this day (0 hides the dot). */
  count: number
}

const keyOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * The day-pill strip from the cinema references: the next `days` days, a count per day, one
 * selected (or none = any day). Clicking the selected day clears it.
 */
export function useDateStrip({
  days = 14,
  selected,
  onSelect,
  dates = [],
}: {
  days?: number
  selected: string | null
  onSelect: (key: string | null) => void
  /** ISO start times; used for the per-day counts. */
  dates?: string[]
}) {
  const list = useMemo<DateStripDay[]>(() => {
    const counts = new Map<string, number>()
    for (const iso of dates) {
      const k = keyOf(new Date(iso))
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return Array.from({ length: days }, (_, i) => {
      const d = new Date(today)
      d.setDate(today.getDate() + i)
      const key = keyOf(d)
      return { key, date: d, isToday: i === 0, count: counts.get(key) ?? 0 }
    })
  }, [days, dates])
  const onKeyDown = useRovingFocus()
  return {
    days: list,
    groupProps: { role: 'listbox', 'aria-label': 'Pick a day', onKeyDown },
    dayProps: (d: DateStripDay) => ({
      type: 'button' as const,
      role: 'option',
      'aria-selected': d.key === selected,
      'data-roving': '',
      'data-state': d.key === selected ? 'on' : 'off',
      onClick: () => onSelect(d.key === selected ? null : d.key),
    }),
  }
}
