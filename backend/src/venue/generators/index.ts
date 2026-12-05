import type { VenueKind, VenueLayout } from '../types.js'
import { ARENA_DEFAULTS, generateArena, type ArenaParams } from './arena.js'
import { GROUND_DEFAULTS, generateGround, type GroundParams } from './ground.js'
import { HALL_DEFAULTS, generateHall, type HallParams } from './hall.js'
import { STADIUM_DEFAULTS, generateStadium, type StadiumParams } from './stadium.js'
import { THEATRE_DEFAULTS, generateTheatre, type TheatreParams } from './theatre.js'

export interface ParamsByKind {
  stadium: StadiumParams
  arena: ArenaParams
  theatre: TheatreParams
  ground: GroundParams
  hall: HallParams
}

export type { ArenaParams, GroundParams, HallParams, StadiumParams, TheatreParams }

export const DEFAULT_PARAMS: ParamsByKind = {
  stadium: STADIUM_DEFAULTS,
  arena: ARENA_DEFAULTS,
  theatre: THEATRE_DEFAULTS,
  ground: GROUND_DEFAULTS,
  hall: HALL_DEFAULTS,
}

type Meta = { id: string; name: string }

export function generateLayout<K extends VenueKind>(
  kind: K,
  params: ParamsByKind[K],
  meta?: Meta,
): VenueLayout {
  switch (kind) {
    case 'stadium':
      return generateStadium(params as StadiumParams, meta)
    case 'arena':
      return generateArena(params as ArenaParams, meta)
    case 'theatre':
      return generateTheatre(params as TheatreParams, meta)
    case 'ground':
      return generateGround(params as GroundParams, meta)
    default:
      return generateHall(params as HallParams, meta)
  }
}

export function layoutStats(layout: VenueLayout) {
  let seats = 0
  let standing = 0
  for (const z of layout.zones) {
    if (z.standing) standing += z.capacity
    else seats += z.capacity
  }
  return { seats, standing, capacity: seats + standing, zones: layout.zones.length }
}
