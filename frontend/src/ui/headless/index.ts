// Headless layer: behaviour, state and accessibility only. No colors, no spacing, no fonts.
// The styled components in src/ui/ wrap these and only add design tokens, so the look can
// change without touching how anything works (and the other way round).

export { useScrolled } from './useScrolled'
export { useSegmented, type SegmentedOption } from './useSegmented'
export { useDateStrip, type DateStripDay } from './useDateStrip'
export { useImageStatus, type ImageStatus } from './useImageStatus'
export { useRovingFocus } from './useRovingFocus'
