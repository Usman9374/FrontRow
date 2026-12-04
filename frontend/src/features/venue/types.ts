// The one layout model every venue uses (docs/ROADMAP.md §3).
// Maps straight onto Oracle: VENUES → ZONES → SEATS. Live status is kept apart.

import type { TierKey } from '@/components/tiers'

export type { TierKey }

export type VenueKind = 'stadium' | 'arena' | 'theatre' | 'ground' | 'hall'

export interface Point {
  x: number
  y: number
}

export interface VenueLayout {
  id: string
  name: string
  kind: VenueKind
  bounds: { w: number; h: number }
  /** Pitch, field, stage, screen, gates: drawn but never sold. */
  assets: Asset[]
  /** Stands, blocks, floor areas. */
  zones: Zone[]
}

export interface Asset {
  id: string
  kind: 'pitch' | 'field' | 'stage' | 'screen' | 'gate' | 'label'
  /** SVG path in layout units. Empty for a pure label. */
  path: string
  label?: string
  /** Where to put the label (defaults to the path's bounding-box centre). */
  labelAt?: Point
}

export interface Zone {
  id: string
  name: string
  tier: TierKey
  /** SVG path of the zone outline. */
  path: string
  /** true = general admission: no seats, capacity only. */
  standing: boolean
  capacity: number
  /** Lower / upper tier (used by 3D). */
  level?: 1 | 2 | 3
  /** Where the zone's name is printed on the map. */
  labelAt?: Point
  /** What seats in this zone face (pitch centre, stage). Chairs rotate toward it. */
  focus?: Point
  /** Empty when standing. */
  rows: Row[]
}

export interface Row {
  label: string
  seats: Seat[]
  /** Overrides the zone's focus, e.g. chairs around a round table face the table. */
  focus?: Point
}

export interface Seat {
  id: string
  /** Printed label, e.g. "B-14". */
  label: string
  x: number
  y: number
  /** Slot index in the row. Aisles skip a slot, so col+1 is only adjacent if it exists. */
  col: number
  accessible?: boolean
}

export type SeatStatus = 'available' | 'held' | 'sold' | 'blocked'

export interface ZoneCount {
  left: number
  capacity: number
}
