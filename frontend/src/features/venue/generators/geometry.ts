// Small geometry helpers shared by the generators. Angles are radians, y points down
// (screen space), so angle 0 is east and π/2 is south.

import type { Point, Row, Seat } from '../types'

export const deg = (d: number) => (d * Math.PI) / 180
const r1 = (n: number) => Math.round(n * 10) / 10

/** Point on an ellipse centred at c. */
export const onEllipse = (c: Point, rx: number, ry: number, a: number): Point => ({
  x: c.x + rx * Math.cos(a),
  y: c.y + ry * Math.sin(a),
})

/** Sample an elliptical arc into `n` points. */
export function arcPoints(c: Point, rx: number, ry: number, a0: number, a1: number, n = 32) {
  const pts: Point[] = []
  for (let i = 0; i <= n; i++) pts.push(onEllipse(c, rx, ry, a0 + ((a1 - a0) * i) / n))
  return pts
}

export function polyPath(pts: Point[], close = true) {
  return pts.map((p, i) => `${i ? 'L' : 'M'}${r1(p.x)} ${r1(p.y)}`).join(' ') + (close ? ' Z' : '')
}

export function rectPath(x: number, y: number, w: number, h: number) {
  return polyPath([
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ])
}

export function roundRectPath(x: number, y: number, w: number, h: number, r: number) {
  return `M${x + r} ${y} H${x + w - r} Q${x + w} ${y} ${x + w} ${y + r} V${y + h - r} Q${x + w} ${y + h} ${x + w - r} ${y + h} H${x + r} Q${x} ${y + h} ${x} ${y + h - r} V${y + r} Q${x} ${y} ${x + r} ${y} Z`
}

export function ellipsePath(c: Point, rx: number, ry: number) {
  return polyPath(arcPoints(c, rx, ry, 0, Math.PI * 2, 96))
}

/** Annular sector between two concentric ellipses (a stand seen from above). */
export function ringSegmentPath(
  c: Point,
  inner: { rx: number; ry: number },
  outer: { rx: number; ry: number },
  a0: number,
  a1: number,
) {
  const n = Math.max(8, Math.ceil(Math.abs(a1 - a0) / deg(2)))
  const out = arcPoints(c, outer.rx, outer.ry, a0, a1, n)
  const inn = arcPoints(c, inner.rx, inner.ry, a1, a0, n)
  return polyPath([...out, ...inn])
}

/**
 * Evenly spaced points along an elliptical arc (by arc length, not by angle), so seats
 * on the flat sides of an oval are as far apart as seats on the ends.
 * Returns the positions of `slots` with spacing `gap`, centred on the arc.
 */
export function slotsAlongArc(
  c: Point,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  spacing: number,
) {
  const N = 240
  const pts = arcPoints(c, rx, ry, a0, a1, N)
  const cum = [0]
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  const total = cum[cum.length - 1]
  const count = Math.max(0, Math.floor(total / spacing))
  const pad = (total - (count - 1) * spacing) / 2
  const out: Point[] = []
  let j = 0
  for (let k = 0; k < count; k++) {
    const d = pad + k * spacing
    while (j < cum.length - 2 && cum[j + 1] < d) j++
    const t = (d - cum[j]) / (cum[j + 1] - cum[j] || 1)
    out.push({
      x: pts[j].x + (pts[j + 1].x - pts[j].x) * t,
      y: pts[j].y + (pts[j + 1].y - pts[j].y) * t,
    })
  }
  return out
}

/** "A".."Z", "AA".."AZ", ... */
export function rowLabel(i: number): string {
  let s = ''
  let n = i
  do {
    s = String.fromCharCode(65 + (n % 26)) + s
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return s
}

/**
 * Turn slot positions into a row. Every `aisleEvery` slots one slot is left empty
 * (an aisle), so seat numbers stay continuous but columns break adjacency.
 */
export function buildRow(
  zoneId: string,
  rowIdx: number,
  slots: Point[],
  opts: { aisleEvery?: number; accessible?: (seatNo: number, of: number) => boolean } = {},
): Row {
  const label = rowLabel(rowIdx)
  const seats: Seat[] = []
  const { aisleEvery = 0 } = opts
  let n = 0
  const realCount = aisleEvery
    ? slots.length - Math.floor(slots.length / (aisleEvery + 1))
    : slots.length
  slots.forEach((p, col) => {
    if (aisleEvery && (col + 1) % (aisleEvery + 1) === 0) return
    n++
    seats.push({
      id: `${zoneId}-${label}-${col}`,
      label: `${label}-${n}`,
      x: r1(p.x),
      y: r1(p.y),
      col,
      ...(opts.accessible?.(n, realCount) ? { accessible: true } : {}),
    })
  })
  return { label, seats }
}

export const centroid = (pts: Point[]): Point => {
  let x = 0
  let y = 0
  for (const p of pts) {
    x += p.x
    y += p.y
  }
  return { x: r1(x / pts.length), y: r1(y / pts.length) }
}

export const seatCount = (rows: Row[]) => rows.reduce((n, r) => n + r.seats.length, 0)
