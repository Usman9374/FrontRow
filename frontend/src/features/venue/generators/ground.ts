// Open ground (festival): standing zones only, as polygons around one or two stages.
// Each zone has a capacity and is sold by quantity, never by seat.

import type { Asset, Point, TierKey, VenueLayout, Zone } from '../types'
import { centroid, polyPath, rectPath, roundRectPath } from './geometry'

export interface GroundParams {
  /** Two stages (main + second) or just one. */
  twoStages: boolean
  vipCapacity: number
  gaCapacity: number
  /** Split GA into this many polygon areas (1–4). */
  gaAreas: number
}

export const GROUND_DEFAULTS: GroundParams = {
  twoStages: true,
  vipCapacity: 1500,
  gaCapacity: 13500,
  gaAreas: 3,
}

export function generateGround(
  p: GroundParams,
  meta: { id: string; name: string } = { id: 'ground', name: 'Ground' },
): VenueLayout {
  const w = 1600
  const h = 1150
  const assets: Asset[] = [
    {
      id: 'stage-main',
      kind: 'stage',
      path: roundRectPath(560, 60, 480, 90, 12),
      label: 'Main Stage',
    },
    { id: 'screen-l', kind: 'screen', path: rectPath(480, 70, 60, 70) },
    { id: 'screen-r', kind: 'screen', path: rectPath(1060, 70, 60, 70) },
    { id: 'gate-a', kind: 'gate', path: rectPath(790, 1100, 24, 24), label: 'Gate A' },
    { id: 'gate-b', kind: 'gate', path: rectPath(40, 640, 24, 24), label: 'Gate B' },
    {
      id: 'food',
      kind: 'label',
      path: roundRectPath(1360, 820, 200, 230, 16),
      label: 'Food court',
    },
  ]
  if (p.twoStages)
    assets.push({
      id: 'stage-2',
      kind: 'stage',
      path: roundRectPath(1380, 200, 90, 300, 12),
      label: 'Stage 2',
      labelAt: { x: 1425, y: 350 },
    })

  const zone = (id: string, name: string, tier: TierKey, pts: Point[], capacity: number): Zone => ({
    id,
    name,
    tier,
    path: polyPath(pts),
    standing: true,
    capacity: Math.max(1, Math.round(capacity)),
    labelAt: centroid(pts),
    rows: [],
  })

  const zones: Zone[] = [
    zone(
      'vip',
      'VIP Lawn',
      'vip',
      [
        { x: 600, y: 190 },
        { x: 1000, y: 190 },
        { x: 1060, y: 360 },
        { x: 540, y: 360 },
      ],
      p.vipCapacity,
    ),
  ]

  // GA areas fan out behind the VIP lawn, split by walkways.
  const areas = Math.max(1, Math.min(4, Math.round(p.gaAreas)))
  const right = p.twoStages ? 1320 : 1480
  const left = 120
  const top = 400
  const bottom = 1040
  const span = (right - left - (areas - 1) * 30) / areas
  const names = ['GA West', 'GA Centre', 'GA East', 'GA Far East']
  for (let i = 0; i < areas; i++) {
    const x0 = left + i * (span + 30)
    const x1 = x0 + span
    const slant = (i - (areas - 1) / 2) * 40
    zones.push(
      zone(
        `ga${i + 1}`,
        areas === 1 ? 'General Admission' : names[i],
        'ga',
        [
          { x: x0 + 40 + slant, y: top },
          { x: x1 - 40 + slant, y: top },
          { x: x1, y: bottom },
          { x: x0, y: bottom },
        ],
        p.gaCapacity / areas,
      ),
    )
  }

  return { id: meta.id, name: meta.name, kind: 'ground', bounds: { w, h }, assets, zones }
}
