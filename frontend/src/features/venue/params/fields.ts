// The organizer-facing parameters of each venue generator, with the ranges the UI allows.
// Shared by the /dev/venues playground, the studio event form and the mock's validation.

import { DEFAULT_PARAMS, type ParamsByKind } from '../generators'
import type { VenueKind } from '../types'

export type ParamField =
  | { key: string; label: string; type: 'range'; min: number; max: number; step?: number }
  | { key: string; label: string; type: 'toggle' }
  | { key: string; label: string; type: 'choice'; options: string[] }

export const VENUE_FIELDS: Record<VenueKind, ParamField[]> = {
  stadium: [
    { key: 'field', label: 'Field', type: 'choice', options: ['oval', 'rect'] },
    { key: 'stands', label: 'Stands', type: 'range', min: 4, max: 12 },
    { key: 'gapDeg', label: 'Gap between stands (°)', type: 'range', min: 0, max: 10, step: 0.5 },
    { key: 'tiers', label: 'Tiers', type: 'choice', options: ['1', '2'] },
    { key: 'rowsPerTier', label: 'Rows per tier', type: 'range', min: 4, max: 40 },
    { key: 'seatSpacing', label: 'Seat spacing', type: 'range', min: 6, max: 14, step: 0.5 },
    { key: 'rowSpacing', label: 'Row spacing', type: 'range', min: 7, max: 16, step: 0.5 },
    { key: 'aisleEvery', label: 'Aisle every N seats', type: 'range', min: 0, max: 30 },
    { key: 'pavilion', label: 'Pavilion boxes', type: 'toggle' },
  ],
  arena: [
    { key: 'stageWidth', label: 'Stage width', type: 'range', min: 240, max: 700, step: 10 },
    { key: 'pitDepth', label: 'Front pit depth', type: 'range', min: 40, max: 240, step: 10 },
    { key: 'floorDepth', label: 'GA floor depth', type: 'range', min: 100, max: 500, step: 10 },
    { key: 'wrapDeg', label: 'Bowl wrap (°)', type: 'range', min: 140, max: 320, step: 5 },
    { key: 'sections', label: 'Sections', type: 'range', min: 3, max: 16 },
    { key: 'lowerRows', label: 'Lower rows', type: 'range', min: 4, max: 30 },
    { key: 'upperRows', label: 'Upper rows', type: 'range', min: 4, max: 30 },
  ],
  theatre: [
    { key: 'orchestraRows', label: 'Orchestra rows', type: 'range', min: 4, max: 30 },
    { key: 'mezzanineRows', label: 'Mezzanine rows', type: 'range', min: 2, max: 16 },
    { key: 'balconyRows', label: 'Balcony rows', type: 'range', min: 2, max: 16 },
    { key: 'fanDeg', label: 'Fan angle (°)', type: 'range', min: 40, max: 140 },
    { key: 'aisles', label: 'Aisles', type: 'range', min: 0, max: 3 },
    { key: 'seatSpacing', label: 'Seat spacing', type: 'range', min: 8, max: 16, step: 0.5 },
    { key: 'rowSpacing', label: 'Row spacing', type: 'range', min: 9, max: 20, step: 0.5 },
  ],
  ground: [
    { key: 'twoStages', label: 'Second stage', type: 'toggle' },
    { key: 'vipCapacity', label: 'VIP capacity', type: 'range', min: 100, max: 5000, step: 100 },
    { key: 'gaCapacity', label: 'GA capacity', type: 'range', min: 1000, max: 40000, step: 500 },
    { key: 'gaAreas', label: 'GA areas', type: 'range', min: 1, max: 4 },
  ],
  hall: [
    { key: 'mode', label: 'Layout', type: 'choice', options: ['rows', 'tables'] },
    { key: 'rows', label: 'Rows', type: 'range', min: 4, max: 40 },
    { key: 'cols', label: 'Seats per row', type: 'range', min: 6, max: 50 },
    { key: 'aisleCount', label: 'Aisles', type: 'range', min: 0, max: 4 },
    { key: 'premiumRows', label: 'Front (premium) rows', type: 'range', min: 0, max: 12 },
    { key: 'tables', label: 'Tables', type: 'range', min: 2, max: 36 },
    { key: 'seatsPerTable', label: 'Seats per table', type: 'range', min: 4, max: 12 },
    { key: 'gaCapacity', label: 'Standing at back', type: 'range', min: 0, max: 400, step: 10 },
  ],
}

/**
 * Keeps generator parameters inside the ranges the controls allow, so a hand-made
 * request can't ask for a million-seat stadium. Unknown keys keep their defaults.
 */
export function clampParams<K extends VenueKind>(kind: K, raw: unknown): ParamsByKind[K] {
  const out = structuredClone(DEFAULT_PARAMS[kind]) as unknown as Record<string, unknown>
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  for (const f of VENUE_FIELDS[kind]) {
    const v = src[f.key]
    if (v === undefined) continue
    if (f.type === 'range') {
      const n = Number(v)
      if (Number.isFinite(n)) out[f.key] = Math.min(f.max, Math.max(f.min, n))
    } else if (f.type === 'toggle') out[f.key] = Boolean(v)
    else if (f.options.includes(String(v)))
      out[f.key] = typeof out[f.key] === 'number' ? Number(v) : String(v)
  }
  return out as unknown as ParamsByKind[K]
}
