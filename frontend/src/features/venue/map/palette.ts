// Canvas can't read CSS variables, so the map reads the tokens once per theme.

import { useMemo } from 'react'
import { TIER_ORDER, type TierKey } from '@/components/tiers'
import { useSettings } from '@/features/settings/settings'

export interface MapPalette {
  dark: boolean
  bg: string
  surface: string
  surface2: string
  line: string
  ink: string
  inkDim: string
  brand: string
  /** Seats you picked. */
  mine: string
  ok: string
  warn: string
  err: string
  tier: Record<TierKey, string>
  field: string
  fieldLine: string
  pitch: string
  stage: string
}

function hex(v: string) {
  const s = v.trim().replace('#', '')
  const full = s.length === 3 ? [...s].map((c) => c + c).join('') : s
  const n = parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Mix two hex colors: t = 0 → a, t = 1 → b. */
export function mix(a: string, b: string, t: number) {
  const A = hex(a)
  const B = hex(b)
  return (
    '#' +
    A.map((c, i) =>
      Math.round(c + (B[i] - c) * t)
        .toString(16)
        .padStart(2, '0'),
    ).join('')
  )
}

/** Hex + alpha → rgba(). */
export function alpha(c: string, a: number) {
  const [r, g, b] = hex(c)
  return `rgba(${r},${g},${b},${a})`
}

function read(): MapPalette {
  const cs = getComputedStyle(document.documentElement)
  const v = (name: string) => cs.getPropertyValue(name).trim() || '#888888'
  const tier = Object.fromEntries(TIER_ORDER.map((t) => [t, v(`--tier-${t}`)])) as Record<
    TierKey,
    string
  >
  const dark = document.documentElement.dataset.theme !== 'light'
  const bg = v('--bg')
  return {
    dark,
    bg,
    surface: v('--surface'),
    surface2: v('--surface-2'),
    line: v('--line'),
    ink: v('--ink'),
    inkDim: v('--ink-dim'),
    brand: v('--brand'),
    mine: v('--mine'),
    ok: v('--ok'),
    warn: v('--warn'),
    err: v('--err'),
    tier,
    field: mix(bg, dark ? '#1f7a4d' : '#3a9a63', dark ? 0.32 : 0.28),
    fieldLine: mix(bg, '#ffffff', dark ? 0.16 : 0.75),
    pitch: mix(bg, '#c9a66b', dark ? 0.45 : 0.55),
    stage: mix(v('--surface-2'), v('--ink'), dark ? 0.1 : 0.06),
  }
}

export function useMapPalette(): MapPalette {
  const theme = useSettings((s) => s.theme)
  // `theme` is the trigger: the CSS variables have already switched when it changes.
  return useMemo(() => (theme ? read() : read()), [theme])
}
