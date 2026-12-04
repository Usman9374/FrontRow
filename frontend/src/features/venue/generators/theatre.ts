// Theatre: curved rows fanning out from the stage, split into orchestra, mezzanine and
// balcony, with aisles left as angular gaps (each block between aisles is its own zone).

import type { Asset, Point, TierKey, VenueLayout, Zone } from '../types'
import {
  buildRow,
  deg,
  onEllipse,
  polyPath,
  arcPoints,
  ringSegmentPath,
  seatCount,
  slotsAlongArc,
} from './geometry'

export interface TheatreParams {
  orchestraRows: number
  mezzanineRows: number
  balconyRows: number
  /** Total angle the seating fans across, in degrees. */
  fanDeg: number
  /** Number of aisles (0–3) splitting each section into blocks. */
  aisles: number
  seatSpacing: number
  rowSpacing: number
}

export const THEATRE_DEFAULTS: TheatreParams = {
  orchestraRows: 15,
  mezzanineRows: 8,
  balconyRows: 9,
  fanDeg: 78,
  aisles: 2,
  seatSpacing: 10,
  rowSpacing: 12,
}

const BLOCK_NAMES: Record<number, string[]> = {
  1: [''],
  2: ['Left', 'Right'],
  3: ['Left', 'Centre', 'Right'],
  4: ['Far Left', 'Left', 'Right', 'Far Right'],
}

export function generateTheatre(
  p: TheatreParams,
  meta: { id: string; name: string } = { id: 'theatre', name: 'Theatre' },
): VenueLayout {
  const sections: { key: string; name: string; tier: TierKey; rows: number; level: 1 | 2 | 3 }[] = [
    { key: 'o', name: 'Orchestra', tier: 'vip', rows: p.orchestraRows, level: 1 },
    { key: 'm', name: 'Mezzanine', tier: 'premium', rows: p.mezzanineRows, level: 2 },
    { key: 'b', name: 'Balcony', tier: 'standard', rows: p.balconyRows, level: 3 },
  ]
  const sectionGap = 34
  const r0 = 130
  let total = r0
  for (const s of sections) total += (s.rows - 1) * p.rowSpacing + sectionGap
  const fan = deg(Math.max(30, Math.min(150, p.fanDeg)))
  const halfW = Math.sin(fan / 2) * total
  const w = Math.ceil(Math.max(halfW * 2, 520) + 160)
  const C: Point = { x: w / 2, y: 150 }
  const h = Math.ceil(C.y + total + 60)

  const stageW = Math.min(w - 120, 440)
  const assets: Asset[] = [
    {
      id: 'stage',
      kind: 'stage',
      path: polyPath([
        { x: C.x - stageW / 2, y: 30 },
        { x: C.x + stageW / 2, y: 30 },
        ...arcPoints(C, stageW / 2, 70, 0, Math.PI, 24),
      ]),
      label: 'Stage',
      labelAt: { x: C.x, y: 80 },
    },
  ]

  const zones: Zone[] = []
  const aisles = Math.max(0, Math.min(3, Math.round(p.aisles)))
  const blocks = aisles + 1
  const aisleGap = deg(3.2)
  const a0All = Math.PI / 2 - fan / 2
  const blockSpan = (fan - aisles * aisleGap) / blocks

  let r = r0
  for (const sec of sections) {
    for (let b = 0; b < blocks; b++) {
      const a0 = a0All + b * (blockSpan + aisleGap)
      const a1 = a0 + blockSpan
      const id = `${sec.key}${b + 1}`
      const rowList = []
      for (let i = 0; i < sec.rows; i++) {
        const rad = r + i * p.rowSpacing
        rowList.push(
          buildRow(id, i, slotsAlongArc(C, rad, rad, a0, a1, p.seatSpacing), {
            accessible:
              sec.level === 1 && i === sec.rows - 1
                ? (k, of) => (b === 0 && k <= 2) || (b === blocks - 1 && k > of - 2)
                : undefined,
          }),
        )
      }
      const rIn = r - 8
      const rOut = r + (sec.rows - 1) * p.rowSpacing + 8
      const blockName = BLOCK_NAMES[blocks][b]
      zones.push({
        id,
        name: blockName ? `${sec.name} ${blockName}` : sec.name,
        tier: sec.tier,
        path: ringSegmentPath(C, { rx: rIn, ry: rIn }, { rx: rOut, ry: rOut }, a0, a1),
        standing: false,
        capacity: seatCount(rowList),
        level: sec.level,
        labelAt: onEllipse(C, (rIn + rOut) / 2, (rIn + rOut) / 2, (a0 + a1) / 2),
        focus: { x: C.x, y: 40 },
        rows: rowList,
      })
    }
    r += (sec.rows - 1) * p.rowSpacing + sectionGap
  }

  return { id: meta.id, name: meta.name, kind: 'theatre', bounds: { w, h }, assets, zones }
}
