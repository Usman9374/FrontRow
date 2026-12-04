// A flat, typed-array view of a layout for drawing and hit-testing 25k+ seats quickly.
// Built once per layout; the map never walks the nested zones → rows → seats tree per frame.

import type { Row, Seat, VenueLayout, Zone } from '../types'

export interface SeatRef {
  seat: Seat
  zone: Zone
  row: Row
  /** Index of the zone in layout.zones. */
  zi: number
  /** Index of the seat within its row. */
  si: number
}

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface MapIndex {
  layout: VenueLayout
  n: number
  xs: Float32Array
  ys: Float32Array
  /** Facing angle (radians) toward the zone's focus point. */
  ang: Float32Array
  refs: SeatRef[]
  byId: Map<string, number>
  /** Global seat index range [start, end) per zone. */
  zoneRange: [number, number][]
  /** Seat bounding box per zone (null for standing zones). */
  zoneBox: (Box | null)[]
  /** Seat radius per zone, in layout units. */
  zoneR: number[]
  zoneById: Map<string, number>
  cell: number
  grid: Map<number, number[]>
}

const key = (cx: number, cy: number) => cx * 100003 + cy

export function buildIndex(layout: VenueLayout): MapIndex {
  let n = 0
  for (const z of layout.zones) for (const r of z.rows) n += r.seats.length
  const xs = new Float32Array(n)
  const ys = new Float32Array(n)
  const ang = new Float32Array(n)
  const refs: SeatRef[] = new Array(n)
  const byId = new Map<string, number>()
  const zoneRange: [number, number][] = []
  const zoneBox: (Box | null)[] = []
  const zoneR: number[] = []
  const zoneById = new Map<string, number>()
  const cell = 24
  const grid = new Map<number, number[]>()

  let i = 0
  layout.zones.forEach((zone, zi) => {
    zoneById.set(zone.id, zi)
    const start = i
    const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
    let minGap = Infinity
    const zoneFocus = zone.focus ?? { x: layout.bounds.w / 2, y: 0 }
    for (const row of zone.rows) {
      const focus = row.focus ?? zoneFocus
      row.seats.forEach((seat, si) => {
        xs[i] = seat.x
        ys[i] = seat.y
        ang[i] = Math.atan2(focus.y - seat.y, focus.x - seat.x)
        refs[i] = { seat, zone, row, zi, si }
        byId.set(seat.id, i)
        if (si > 0) {
          const prev = row.seats[si - 1]
          const d = Math.hypot(seat.x - prev.x, seat.y - prev.y)
          if (d > 0 && d < minGap) minGap = d
        }
        if (seat.x < box.x0) box.x0 = seat.x
        if (seat.y < box.y0) box.y0 = seat.y
        if (seat.x > box.x1) box.x1 = seat.x
        if (seat.y > box.y1) box.y1 = seat.y
        const k = key(Math.floor(seat.x / cell), Math.floor(seat.y / cell))
        const bucket = grid.get(k)
        if (bucket) bucket.push(i)
        else grid.set(k, [i])
        i++
      })
    }
    zoneRange.push([start, i])
    const r = Number.isFinite(minGap) ? minGap * 0.42 : 4
    zoneR.push(r)
    zoneBox.push(
      i > start ? { x0: box.x0 - r, y0: box.y0 - r, x1: box.x1 + r, y1: box.y1 + r } : null,
    )
  })

  return { layout, n, xs, ys, ang, refs, byId, zoneRange, zoneBox, zoneR, zoneById, cell, grid }
}

/** The seat under a layout-space point, if any (within `slack` × its radius). */
export function hitSeat(ix: MapIndex, x: number, y: number, slack = 1.35): number | null {
  const cx = Math.floor(x / ix.cell)
  const cy = Math.floor(y / ix.cell)
  let best: number | null = null
  let bestD = Infinity
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) {
      const bucket = ix.grid.get(key(cx + dx, cy + dy))
      if (!bucket) continue
      for (const i of bucket) {
        const d = Math.hypot(ix.xs[i] - x, ix.ys[i] - y)
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
    }
  if (best === null) return null
  return bestD <= ix.zoneR[ix.refs[best].zi] * slack ? best : null
}

/** The nearest seat within `radius` (used to tell which zone the pointer is over). */
export function nearestSeat(ix: MapIndex, x: number, y: number, radius: number): number | null {
  const reach = Math.ceil(radius / ix.cell)
  const cx = Math.floor(x / ix.cell)
  const cy = Math.floor(y / ix.cell)
  let best: number | null = null
  let bestD = radius
  for (let dx = -reach; dx <= reach; dx++)
    for (let dy = -reach; dy <= reach; dy++) {
      const bucket = ix.grid.get(key(cx + dx, cy + dy))
      if (!bucket) continue
      for (const i of bucket) {
        const d = Math.hypot(ix.xs[i] - x, ix.ys[i] - y)
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
    }
  return best
}
