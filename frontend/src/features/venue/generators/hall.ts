// Hall: flat rows split by aisles (lecture/auditorium), or round tables (gala/dinner),
// with an optional standing strip at the back.

import type { Asset, Point, Row, VenueLayout, Zone } from '../types'
import { buildRow, polyPath, rectPath, roundRectPath, seatCount } from './geometry'

export interface HallParams {
  mode: 'rows' | 'tables'
  rows: number
  cols: number
  /** Seat columns after which an aisle runs (rows mode). */
  aisleCount: number
  /** The first N rows are the premium block. */
  premiumRows: number
  tables: number
  seatsPerTable: number
  /** Standing strip at the back (0 = none). */
  gaCapacity: number
  seatSpacing: number
  rowSpacing: number
}

export const HALL_DEFAULTS: HallParams = {
  mode: 'rows',
  rows: 22,
  cols: 26,
  aisleCount: 2,
  premiumRows: 5,
  tables: 12,
  seatsPerTable: 8,
  gaCapacity: 80,
  seatSpacing: 11,
  rowSpacing: 14,
}

export function generateHall(
  p: HallParams,
  meta: { id: string; name: string } = { id: 'hall', name: 'Hall' },
): VenueLayout {
  return p.mode === 'tables' ? tables(p, meta) : rows(p, meta)
}

function frame(w: number, stageW: number, gaTop: number, p: HallParams) {
  const assets: Asset[] = [
    {
      id: 'stage',
      kind: 'stage',
      path: roundRectPath(w / 2 - stageW / 2, 40, stageW, 70, 10),
      label: 'Stage',
    },
    { id: 'screen', kind: 'screen', path: rectPath(w / 2 - stageW * 0.3, 22, stageW * 0.6, 8) },
  ]
  const zones: Zone[] = []
  if (p.gaCapacity > 0) {
    const pts: Point[] = [
      { x: 40, y: gaTop },
      { x: w - 40, y: gaTop },
      { x: w - 40, y: gaTop + 70 },
      { x: 40, y: gaTop + 70 },
    ]
    zones.push({
      id: 'ga',
      name: 'Standing (back)',
      tier: 'ga',
      path: polyPath(pts),
      standing: true,
      capacity: Math.round(p.gaCapacity),
      labelAt: { x: w / 2, y: gaTop + 35 },
      rows: [],
    })
  }
  return { assets, zones }
}

function rows(p: HallParams, meta: { id: string; name: string }): VenueLayout {
  const cols = Math.max(4, Math.round(p.cols))
  const aisles = Math.max(0, Math.min(4, Math.round(p.aisleCount)))
  const blockSize = Math.ceil(cols / (aisles + 1))
  const slotsN = cols + aisles
  const width = (slotsN - 1) * p.seatSpacing
  const w = Math.ceil(Math.max(width + 160, 420))
  const x0 = (w - width) / 2
  const yStart = 160
  const premium = Math.max(0, Math.min(p.rows, Math.round(p.premiumRows)))

  const make = (id: string, from: number, to: number, startY: number): Row[] => {
    const out: Row[] = []
    for (let r = from; r < to; r++) {
      const y = startY + (r - from) * p.rowSpacing
      const slots: Point[] = []
      for (let k = 0; k < slotsN; k++) slots.push({ x: x0 + k * p.seatSpacing, y })
      const row = buildRow(id, r, slots, {
        aisleEvery: aisles ? blockSize : 0,
        accessible: r === to - 1 ? (n, of) => n <= 2 || n > of - 2 : undefined,
      })
      // Trim the last block's spare slots so the right edge lines up with the column count.
      row.seats = row.seats.slice(0, cols)
      out.push(row)
    }
    return out
  }

  const zones: Zone[] = []
  const blockGap = 26
  let y = yStart
  const focus = { x: w / 2, y: 70 }
  if (premium > 0) {
    const rs = make('fr', 0, premium, y)
    const h = (premium - 1) * p.rowSpacing
    zones.push({
      id: 'fr',
      name: 'Front Rows',
      tier: 'premium',
      path: rectPath(x0 - 12, y - 10, width + 24, h + 20),
      standing: false,
      capacity: seatCount(rs),
      labelAt: { x: w / 2, y: y + h / 2 },
      focus,
      rows: rs,
    })
    y += h + blockGap
  }
  const rest = Math.max(0, Math.round(p.rows) - premium)
  if (rest > 0) {
    const rs = make('st', premium, premium + rest, y)
    const h = (rest - 1) * p.rowSpacing
    zones.push({
      id: 'st',
      name: 'Standard',
      tier: 'standard',
      path: rectPath(x0 - 12, y - 10, width + 24, h + 20),
      standing: false,
      capacity: seatCount(rs),
      labelAt: { x: w / 2, y: y + h / 2 },
      focus,
      rows: rs,
    })
    y += h + blockGap
  }
  const f = frame(w, Math.min(width, 360), y + 10, p)
  const h = Math.ceil(y + (p.gaCapacity > 0 ? 110 : 30))
  return {
    id: meta.id,
    name: meta.name,
    kind: 'hall',
    bounds: { w, h },
    assets: f.assets,
    zones: [...zones, ...f.zones],
  }
}

function tables(p: HallParams, meta: { id: string; name: string }): VenueLayout {
  const n = Math.max(2, Math.round(p.tables))
  const per = Math.max(4, Math.min(12, Math.round(p.seatsPerTable)))
  const perRow = Math.min(6, Math.ceil(Math.sqrt(n * 1.6)))
  const gridRows = Math.ceil(n / perRow)
  const cell = 150
  const w = perRow * cell + 160
  const yStart = 220
  const premiumTables = Math.min(n, perRow) // the front line of tables

  const make = (id: string, from: number, to: number): Row[] => {
    const out: Row[] = []
    for (let t = from; t < to; t++) {
      const gx = t % perRow
      const gy = Math.floor(t / perRow)
      const cx = 80 + cell / 2 + gx * cell
      const cy = yStart + gy * cell
      const slots: Point[] = []
      for (let k = 0; k < per; k++) {
        const a = -Math.PI / 2 + (k / per) * Math.PI * 2
        slots.push({ x: cx + Math.cos(a) * 44, y: cy + Math.sin(a) * 44 })
      }
      const row = buildRow(id, t, slots)
      row.label = `T${t + 1}`
      row.focus = { x: cx, y: cy }
      row.seats = row.seats.map((s, i) => ({
        ...s,
        id: `${id}-T${t + 1}-${i}`,
        label: `T${t + 1}-${i + 1}`,
      }))
      out.push(row)
    }
    return out
  }

  const zones: Zone[] = []
  const front = make('tf', 0, premiumTables)
  zones.push({
    id: 'tf',
    name: 'Front Tables',
    tier: 'premium',
    path: roundRectPath(80, yStart - cell / 2 + 6, perRow * cell, cell - 12, 18),
    standing: false,
    capacity: seatCount(front),
    labelAt: { x: w / 2, y: yStart - cell / 2 + 18 },
    rows: front,
  })
  if (n > premiumTables) {
    const back = make('tb', premiumTables, n)
    const top = yStart + cell / 2 + 6
    zones.push({
      id: 'tb',
      name: 'Tables',
      tier: 'standard',
      path: roundRectPath(80, top, perRow * cell, (gridRows - 1) * cell - 12, 18),
      standing: false,
      capacity: seatCount(back),
      labelAt: { x: w / 2, y: top + 12 },
      rows: back,
    })
  }
  const end = yStart + gridRows * cell - cell / 2 + 20
  const f = frame(w, 360, end, p)
  // Tables themselves are drawn as assets so they read as furniture.
  const tablesAssets: Asset[] = []
  for (let t = 0; t < n; t++) {
    const cx = 80 + cell / 2 + (t % perRow) * cell
    const cy = yStart + Math.floor(t / perRow) * cell
    tablesAssets.push({
      id: `table-${t + 1}`,
      kind: 'label',
      path: polyPath(
        Array.from({ length: 24 }, (_, k) => ({
          x: cx + Math.cos((k / 24) * Math.PI * 2) * 28,
          y: cy + Math.sin((k / 24) * Math.PI * 2) * 28,
        })),
      ),
      label: `T${t + 1}`,
      labelAt: { x: cx, y: cy },
    })
  }
  return {
    id: meta.id,
    name: meta.name,
    kind: 'hall',
    bounds: { w, h: Math.ceil(end + (p.gaCapacity > 0 ? 100 : 20)) },
    assets: [...f.assets, ...tablesAssets],
    zones: [...zones, ...f.zones],
  }
}
