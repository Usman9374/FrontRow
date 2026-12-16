// Draws every visible seat straight onto the layer's canvas in a handful of fill calls
// (one path per state per zone), instead of one Konva node per seat. That is what keeps a
// 26k-seat stadium smooth. Level of detail: squares → dots → chairs as you zoom in.

import type { TierKey } from '@/components/tiers'
import type { SeatStatus } from '../types'
import type { Box, MapIndex } from './mapIndex'
import { alpha, mix, type MapPalette } from './palette'

export interface SeatDrawState {
  ix: MapIndex
  pal: MapPalette
  /** Visible area in layout units. */
  view: Box
  scale: number
  status: Map<string, SeatStatus>
  selected: Set<string>
  preview: { ids: Set<string>; ok: boolean } | null
  hovered: number | null
  /** Seats in this zone that can't be part of a valid pick dim to 28%. */
  focusZone: number | null
  pickable: Set<string> | null
  highlightTier: TierKey | null
  /** seatId → time it changed (ms), for the flash ring. */
  flashes: Map<string, number>
  now: number
  animate: boolean
}

const TAU = Math.PI * 2
export const FLASH_MS = 1400

type Lod = 0 | 1 | 2

function addSeat(ctx: CanvasRenderingContext2D, ix: MapIndex, i: number, r: number, lod: Lod) {
  const x = ix.xs[i]
  const y = ix.ys[i]
  if (lod === 0) {
    ctx.rect(x - r, y - r, r * 2, r * 2)
    return
  }
  if (lod === 1) {
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, TAU)
    return
  }
  // Chair: square front edge toward the pitch/stage, rounded back.
  const a = ix.ang[i]
  const ux = Math.cos(a)
  const uy = Math.sin(a)
  const vx = -uy
  const vy = ux
  const bx = x - 0.08 * r * ux
  const by = y - 0.08 * r * uy
  const R = 0.92 * r
  ctx.moveTo(bx + 0.85 * r * ux + R * vx, by + 0.85 * r * uy + R * vy)
  ctx.lineTo(bx + R * vx, by + R * vy)
  ctx.arc(bx, by, R, a + Math.PI / 2, a + (3 * Math.PI) / 2)
  ctx.lineTo(bx + 0.85 * r * ux - R * vx, by + 0.85 * r * uy - R * vy)
  ctx.closePath()
}

function fillSeats(
  ctx: CanvasRenderingContext2D,
  ix: MapIndex,
  list: number[],
  r: number,
  lod: Lod,
  fill: string,
) {
  if (!list.length) return
  ctx.beginPath()
  for (const i of list) addSeat(ctx, ix, i, r, lod)
  ctx.fillStyle = fill
  ctx.fill()
}

/** Diagonal stripes clipped to a set of seats (held: moving, blocked: cross-hatched). */
function stripes(
  ctx: CanvasRenderingContext2D,
  d: SeatDrawState,
  list: number[],
  r: number,
  lod: Lod,
  color: string,
  cross: boolean,
  offset: number,
) {
  if (!list.length) return
  const { ix, view, scale } = d
  ctx.save()
  ctx.beginPath()
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const i of list) {
    addSeat(ctx, ix, i, r, lod)
    x0 = Math.min(x0, ix.xs[i] - r)
    y0 = Math.min(y0, ix.ys[i] - r)
    x1 = Math.max(x1, ix.xs[i] + r)
    y1 = Math.max(y1, ix.ys[i] + r)
  }
  ctx.clip()
  x0 = Math.max(x0, view.x0)
  y0 = Math.max(y0, view.y0)
  x1 = Math.min(x1, view.x1)
  y1 = Math.min(y1, view.y1)
  const step = 5 / scale
  const h = y1 - y0
  ctx.beginPath()
  const off = offset % step
  for (let x = x0 - h - step + off; x < x1 + step; x += step) {
    ctx.moveTo(x, y1)
    ctx.lineTo(x + h, y0)
    if (cross) {
      ctx.moveTo(x, y0)
      ctx.lineTo(x + h, y1)
    }
  }
  ctx.strokeStyle = color
  ctx.lineWidth = 1.3 / scale
  ctx.stroke()
  ctx.restore()
}

export function drawSeats(ctx: CanvasRenderingContext2D, d: SeatDrawState) {
  const { ix, pal, view, scale, status, selected, preview, flashes, now } = d
  const t = d.animate ? now : 0

  const avail: number[] = []
  const dim: number[] = []
  const held: number[] = []
  const sold: number[] = []
  const blocked: number[] = []
  const mine: number[] = []
  const prev: number[] = []
  const flashing: number[] = []

  for (let zi = 0; zi < ix.zoneRange.length; zi++) {
    const box = ix.zoneBox[zi]
    if (!box) continue
    if (box.x1 < view.x0 || box.x0 > view.x1 || box.y1 < view.y0 || box.y0 > view.y1) continue
    const zone = ix.layout.zones[zi]
    const r = ix.zoneR[zi]
    const sr = r * scale
    const lod: Lod = sr < 2.2 ? 0 : sr < 6 ? 1 : 2
    const color = pal.tier[zone.tier]
    const tierDim = d.highlightTier !== null && d.highlightTier !== zone.tier
    const checkPickable = d.focusZone === zi && d.pickable

    avail.length = dim.length = held.length = sold.length = 0
    blocked.length = mine.length = prev.length = flashing.length = 0

    const [start, end] = ix.zoneRange[zi]
    const pad = r * 2
    for (let i = start; i < end; i++) {
      const x = ix.xs[i]
      const y = ix.ys[i]
      if (x < view.x0 - pad || x > view.x1 + pad || y < view.y0 - pad || y > view.y1 + pad) continue
      const id = ix.refs[i].seat.id
      const f = flashes.get(id)
      if (f !== undefined && now - f < FLASH_MS) flashing.push(i)
      if (preview?.ids.has(id)) {
        prev.push(i)
        continue
      }
      if (selected.has(id)) {
        mine.push(i)
        continue
      }
      const s = status.get(id)
      if (s === 'sold') sold.push(i)
      else if (s === 'held') held.push(i)
      else if (s === 'blocked') blocked.push(i)
      else if (tierDim || (checkPickable && !d.pickable!.has(id))) dim.push(i)
      else avail.push(i)
    }

    const soldFill = alpha(mix(pal.line, pal.inkDim, 0.3), pal.dark ? 0.55 : 0.6)
    fillSeats(ctx, ix, sold, r, lod, soldFill)
    fillSeats(ctx, ix, blocked, r, lod, alpha(pal.inkDim, 0.16))
    fillSeats(ctx, ix, held, r, lod, alpha(color, tierDim ? 0.12 : 0.35))
    fillSeats(ctx, ix, dim, r, lod, alpha(color, 0.28))
    fillSeats(ctx, ix, avail, r, lod, color)

    // Chairs get a backrest: a darker band along the rounded back.
    if (lod === 2) {
      ctx.beginPath()
      for (const i of [...avail, ...dim, ...held]) {
        const a = ix.ang[i]
        const bx = ix.xs[i] - 0.08 * r * Math.cos(a)
        const by = ix.ys[i] - 0.08 * r * Math.sin(a)
        const R = 0.72 * r
        ctx.moveTo(bx + R * Math.cos(a + Math.PI * 0.62), by + R * Math.sin(a + Math.PI * 0.62))
        ctx.arc(bx, by, R, a + Math.PI * 0.62, a + Math.PI * 1.38)
      }
      ctx.strokeStyle = alpha(pal.bg, 0.32)
      ctx.lineWidth = r * 0.22
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.lineCap = 'butt'
    }

    if (lod >= 1 && sr >= 3) {
      stripes(ctx, d, held, r, lod, alpha(color, 0.9), false, t / 60)
      stripes(ctx, d, blocked, r, lod, alpha(pal.inkDim, 0.55), true, 0)
    }

    // Sold: a small ×.
    if (lod >= 1 && sr >= 5 && sold.length) {
      ctx.beginPath()
      const k = r * 0.38
      for (const i of sold) {
        const x = ix.xs[i]
        const y = ix.ys[i]
        ctx.moveTo(x - k, y - k)
        ctx.lineTo(x + k, y + k)
        ctx.moveTo(x + k, y - k)
        ctx.lineTo(x - k, y + k)
      }
      ctx.strokeStyle = alpha(pal.inkDim, 0.7)
      ctx.lineWidth = 1.2 / scale
      ctx.stroke()
    }

    // Accessible glyph (a wheel and a head) on free seats when close enough.
    if (lod === 2 && sr >= 7) {
      ctx.beginPath()
      for (const i of [...avail, ...dim, ...mine]) {
        if (!ix.refs[i].seat.accessible) continue
        const x = ix.xs[i]
        const y = ix.ys[i]
        ctx.moveTo(x + r * 0.42, y + r * 0.12)
        ctx.arc(x, y + r * 0.12, r * 0.42, 0, TAU)
        ctx.moveTo(x + r * 0.14, y - r * 0.5)
        ctx.arc(x, y - r * 0.5, r * 0.14, 0, TAU)
      }
      ctx.strokeStyle = pal.bg
      ctx.lineWidth = Math.max(r * 0.14, 1 / scale)
      ctx.stroke()
    }

    // Selected: a midnight seat (sky in dark mode), tier ring, slow pulsing glow.
    if (mine.length) {
      const pulse = d.animate ? 0.5 + 0.5 * Math.sin(now / 420) : 0.6
      ctx.beginPath()
      for (const i of mine) {
        ctx.moveTo(ix.xs[i] + r * (1.5 + pulse * 0.5), ix.ys[i])
        ctx.arc(ix.xs[i], ix.ys[i], r * (1.5 + pulse * 0.5), 0, TAU)
      }
      ctx.fillStyle = alpha(color, 0.18 + pulse * 0.14)
      ctx.fill()
      fillSeats(ctx, ix, mine, r, lod, pal.mine)
      ctx.beginPath()
      for (const i of mine) addSeat(ctx, ix, i, r, lod)
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(r * 0.32, 1.5 / scale)
      ctx.stroke()
    }

    // Hover / group preview: lifted 1.15×, ringed (red when the pick is refused).
    if (prev.length) {
      const rr = r * 1.15
      fillSeats(
        ctx,
        ix,
        prev,
        rr,
        Math.max(lod, 1) as Lod,
        preview!.ok ? mix(color, '#ffffff', 0.35) : alpha(color, 0.5),
      )
      ctx.beginPath()
      for (const i of prev) addSeat(ctx, ix, i, rr, Math.max(lod, 1) as Lod)
      ctx.strokeStyle = preview!.ok ? '#ffffff' : pal.err
      ctx.lineWidth = Math.max(1.5 / scale, r * 0.18)
      ctx.stroke()
    }

    // Seat numbers when very close.
    if (lod === 2 && sr >= 13) {
      ctx.font = `600 ${r * 0.72}px "Geist Variable", system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = pal.dark ? 'rgba(7,8,12,0.75)' : 'rgba(255,255,255,0.85)'
      for (const i of [...avail, ...mine, ...prev]) {
        const label = ix.refs[i].seat.label
        ctx.fillText(label.slice(label.lastIndexOf('-') + 1), ix.xs[i], ix.ys[i] + r * 0.04)
      }
    }

    // Seats that just changed under someone else's hand: an expanding amber ring.
    if (flashing.length) {
      for (const i of flashing) {
        const k = (now - flashes.get(ix.refs[i].seat.id)!) / FLASH_MS
        ctx.beginPath()
        ctx.arc(ix.xs[i], ix.ys[i], r * (1.2 + k * 2.2), 0, TAU)
        ctx.strokeStyle = alpha(pal.warn, 1 - k)
        ctx.lineWidth = Math.max(2 / scale, r * 0.3)
        ctx.stroke()
      }
    }
  }
}
