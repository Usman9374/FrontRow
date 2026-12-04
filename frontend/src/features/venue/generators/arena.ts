// Arena (concert): stage at the top, a standing front pit and GA floor in front of it,
// and seated sections wrapping around the floor in a horseshoe.

import type { Asset, Point, VenueLayout, Zone } from '../types'
import {
  buildRow,
  deg,
  onEllipse,
  rectPath,
  ringSegmentPath,
  roundRectPath,
  seatCount,
  slotsAlongArc,
} from './geometry'

export interface ArenaParams {
  stageWidth: number
  /** Depth of the standing front pit (VIP). */
  pitDepth: number
  /** Depth of the GA floor behind the pit. */
  floorDepth: number
  /** How far the seated bowl wraps around the floor, in degrees (180–300). */
  wrapDeg: number
  sections: number
  lowerRows: number
  upperRows: number
  seatSpacing: number
  rowSpacing: number
}

export const ARENA_DEFAULTS: ArenaParams = {
  stageWidth: 420,
  pitDepth: 120,
  floorDepth: 300,
  wrapDeg: 260,
  sections: 9,
  lowerRows: 15,
  upperRows: 17,
  seatSpacing: 8,
  rowSpacing: 9,
}

/** People per square layout unit on a standing floor. */
const DENSITY = 1 / 90

export function generateArena(
  p: ArenaParams,
  meta: { id: string; name: string } = { id: 'arena', name: 'Arena' },
): VenueLayout {
  const floorW = p.stageWidth * 1.45
  const pitW = p.stageWidth * 0.9
  const floorTotal = p.pitDepth + p.floorDepth
  const R0 = Math.max(floorW / 2, floorTotal * 0.62) + 60
  const lowerDepth = (p.lowerRows - 1) * p.rowSpacing
  const upperDepth = (p.upperRows - 1) * p.rowSpacing
  const concourse = 32
  const outer = R0 + lowerDepth + concourse + upperDepth + 40
  const w = Math.ceil(outer * 2 + 80)
  const stageH = 80
  const top = 70
  const stageBottom = top + stageH + 50
  const F: Point = { x: w / 2, y: stageBottom + floorTotal * 0.45 }
  const h = Math.ceil(F.y + outer + 40)
  const cx = w / 2

  const assets: Asset[] = [
    {
      id: 'screen',
      kind: 'screen',
      path: rectPath(cx - p.stageWidth * 0.35, top - 26, p.stageWidth * 0.7, 10),
    },
    {
      id: 'stage',
      kind: 'stage',
      path: roundRectPath(cx - p.stageWidth / 2, top, p.stageWidth, stageH, 10),
      label: 'Stage',
    },
    {
      id: 'runway',
      kind: 'stage',
      path: rectPath(cx - 18, top + stageH, 36, 50),
    },
  ]

  const zones: Zone[] = []
  const pitY = stageBottom
  zones.push({
    id: 'pit',
    name: 'Front Row',
    tier: 'vip',
    path: roundRectPath(cx - pitW / 2, pitY, pitW, p.pitDepth, 8),
    standing: true,
    capacity: Math.round(pitW * p.pitDepth * DENSITY),
    labelAt: { x: cx, y: pitY + p.pitDepth / 2 },
    rows: [],
  })
  const floorY = pitY + p.pitDepth + 14
  zones.push({
    id: 'floor',
    name: 'Floor Pit',
    tier: 'ga',
    path: roundRectPath(cx - floorW / 2, floorY, floorW, p.floorDepth - 14, 12),
    standing: true,
    capacity: Math.round(floorW * (p.floorDepth - 14) * DENSITY),
    labelAt: { x: cx, y: floorY + (p.floorDepth - 14) / 2 },
    rows: [],
  })

  const wrap = deg(Math.max(120, Math.min(320, p.wrapDeg)))
  const n = Math.max(3, Math.round(p.sections))
  const gap = deg(2.5)
  const start = Math.PI / 2 - wrap / 2
  const span = wrap / n

  for (const level of [1, 2] as const) {
    const r0 = level === 1 ? R0 : R0 + lowerDepth + concourse
    const rows = level === 1 ? p.lowerRows : p.upperRows
    for (let s = 0; s < n; s++) {
      const a0 = start + s * span + gap / 2
      const a1 = start + (s + 1) * span - gap / 2
      const id = `${level === 1 ? 'l' : 'u'}${s + 1}`
      const rowList = []
      for (let r = 0; r < rows; r++) {
        const rad = r0 + r * p.rowSpacing
        rowList.push(
          buildRow(id, r, slotsAlongArc(F, rad, rad, a0, a1, p.seatSpacing), {
            aisleEvery: 0,
            accessible: level === 1 && r === rows - 1 ? (k, of) => k <= 2 || k > of - 2 : undefined,
          }),
        )
      }
      const rIn = r0 - 8
      const rOut = r0 + (rows - 1) * p.rowSpacing + 8
      const mid = (a0 + a1) / 2
      zones.push({
        id,
        name: `${level === 1 ? 'Lower' : 'Upper'} ${level * 100 + s + 1}`,
        tier: level === 1 ? 'premium' : 'general',
        path: ringSegmentPath(F, { rx: rIn, ry: rIn }, { rx: rOut, ry: rOut }, a0, a1),
        standing: false,
        capacity: seatCount(rowList),
        level,
        labelAt: onEllipse(F, (rIn + rOut) / 2, (rIn + rOut) / 2, mid),
        focus: { x: cx, y: top + stageH / 2 },
        rows: rowList,
      })
    }
  }

  return { id: meta.id, name: meta.name, kind: 'arena', bounds: { w, h }, assets, zones }
}
