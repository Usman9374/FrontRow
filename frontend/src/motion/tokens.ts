// Motion rules from docs/ROADMAP.md §2. Written once, used everywhere.
// Durations are in seconds (what `motion` expects).

export const dur = {
  fast: 0.12,
  base: 0.22,
  slow: 0.42,
  epic: 1.1,
} as const

export const ease = {
  out: [0.2, 0.7, 0.2, 1],
  inOut: [0.65, 0, 0.35, 1],
} as const

export const springPop = { type: 'spring', stiffness: 420, damping: 24 } as const
export const springSoft = { type: 'spring', stiffness: 180, damping: 26 } as const

export const stagger = {
  step: 0.055,
  max: 8,
} as const

/** Delay for item i in a staggered list. Items past `max` arrive together. */
export const staggerDelay = (i: number, step: number = stagger.step) =>
  Math.min(i, stagger.max) * step
