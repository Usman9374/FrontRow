export type TierKey = 'vip' | 'premium' | 'enclosure' | 'standard' | 'general' | 'ga'

export const TIER_ORDER: TierKey[] = ['vip', 'premium', 'enclosure', 'standard', 'general', 'ga']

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
  assets: Asset[]
  zones: Zone[]
}

export interface Asset {
  id: string
  kind: 'pitch' | 'field' | 'stage' | 'screen' | 'gate' | 'label'
  path: string
  label?: string
  labelAt?: Point
}

export interface Zone {
  id: string
  name: string
  tier: TierKey
  path: string
  standing: boolean
  capacity: number
  level?: 1 | 2 | 3
  labelAt?: Point
  focus?: Point
  rows: Row[]
}

export interface Row {
  label: string
  seats: Seat[]
  focus?: Point
}

export interface Seat {
  id: string
  label: string
  x: number
  y: number
  col: number
  accessible?: boolean
}

export type SeatStatus = 'available' | 'held' | 'sold' | 'blocked'
