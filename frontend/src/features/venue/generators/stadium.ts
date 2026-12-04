// Stadium: stands are ring segments around an oval (cricket) or rectangular (football)
// field. Seats sit on elliptical arcs; each row's radius grows by the row spacing.

import type { Asset, Point, TierKey, VenueLayout, Zone } from '../types'
import {
  buildRow,
  deg,
  ellipsePath,
  onEllipse,
  rectPath,
  ringSegmentPath,
  seatCount,
  slotsAlongArc,
} from './geometry'

export interface StadiumParams {
  field: 'oval' | 'rect'
  /** Number of stands around the field (4–12). */
  stands: number
  /** Gap between neighbouring stands, in degrees (gates and stairs go here). */
  gapDeg: number
  tiers: 1 | 2
  rowsPerTier: number
  seatSpacing: number
  rowSpacing: number
  /** An aisle every N seats inside a stand (0 = none). */
  aisleEvery: number
  /** Stand 0's lower tier becomes VIP pavilion boxes. */
  pavilion: boolean
  premiumStands: number[]
  enclosureStands: number[]
}

export const STADIUM_DEFAULTS: StadiumParams = {
  field: 'oval',
  stands: 8,
  gapDeg: 3.5,
  tiers: 2,
  rowsPerTier: 31,
  seatSpacing: 8,
  rowSpacing: 9,
  aisleEvery: 16,
  pavilion: true,
  premiumStands: [1, 7],
  enclosureStands: [2, 3, 5, 6],
}

const STAND_NAMES = [
  'Pavilion',
  'Imran Khan',
  'Wasim Akram',
  'Fazal Mahmood',
  'Hanif Mohammad',
  'Zaheer Abbas',
  'Javed Miandad',
  'Abdul Qadir',
  'Waqar Younis',
  'Majid Khan',
  'Sarfaraz Nawaz',
  'Mushtaq Mohammad',
]

export function generateStadium(
  p: StadiumParams,
  meta: { id: string; name: string } = { id: 'stadium', name: 'Stadium' },
): VenueLayout {
  const stands = Math.max(2, Math.min(12, Math.round(p.stands)))
  const field = p.field === 'oval' ? { rx: 360, ry: 300 } : { rx: 330 * 1.18, ry: 210 * 1.3 } // an ellipse that clears the rectangle's corners
  const lowerInset = 46
  const concourse = 34
  const depth = (p.rowsPerTier - 1) * p.rowSpacing
  const tiersN = p.tiers === 2 ? 2 : 1
  const outerR = lowerInset + depth + (tiersN === 2 ? concourse + depth : 0) + 40
  const w = Math.ceil((field.rx + outerR) * 2 + 80)
  const h = Math.ceil((field.ry + outerR) * 2 + 80)
  const c: Point = { x: w / 2, y: h / 2 }

  const assets: Asset[] = []
  if (p.field === 'oval') {
    assets.push({ id: 'field', kind: 'field', path: ellipsePath(c, field.rx, field.ry) })
    assets.push({
      id: 'circle',
      kind: 'label',
      path: ellipsePath(c, field.rx * 0.55, field.ry * 0.6),
      label: '30-yard circle',
      labelAt: { x: c.x, y: c.y - field.ry * 0.6 + 16 },
    })
    assets.push({
      id: 'pitch',
      kind: 'pitch',
      path: rectPath(c.x - 11, c.y - 62, 22, 124),
      label: 'Pitch',
    })
  } else {
    const fw = 660
    const fh = 420
    assets.push({
      id: 'field',
      kind: 'field',
      path: rectPath(c.x - fw / 2, c.y - fh / 2, fw, fh),
    })
    assets.push({
      id: 'halfway',
      kind: 'label',
      path: `M${c.x} ${c.y - fh / 2} L${c.x} ${c.y + fh / 2} ${ellipsePath(c, 56, 56)}`,
      label: '',
    })
    assets.push({
      id: 'box-w',
      kind: 'label',
      path: rectPath(c.x - fw / 2, c.y - 100, 100, 200),
      label: '',
    })
    assets.push({
      id: 'box-e',
      kind: 'label',
      path: rectPath(c.x + fw / 2 - 100, c.y - 100, 100, 200),
      label: '',
    })
  }

  const span = (Math.PI * 2) / stands
  const gap = deg(p.gapDeg)
  const zones: Zone[] = []

  for (let s = 0; s < stands; s++) {
    const mid = -Math.PI / 2 + s * span
    const a0 = mid - span / 2 + gap / 2
    const a1 = mid + span / 2 - gap / 2
    const standName = STAND_NAMES[s % STAND_NAMES.length]

    for (let t = 0; t < tiersN; t++) {
      const isPavilion = p.pavilion && s === 0 && t === 0
      const start = field.rx + lowerInset + (t === 1 ? depth + concourse : 0)
      const startY = field.ry + lowerInset + (t === 1 ? depth + concourse : 0)
      const rows = isPavilion ? Math.min(p.rowsPerTier, 12) : p.rowsPerTier
      const spacing = isPavilion ? p.seatSpacing * 1.3 : p.seatSpacing
      const rowGap = isPavilion ? p.rowSpacing * 1.4 : p.rowSpacing

      let tier: TierKey
      if (t === 1) tier = s === 0 ? 'premium' : 'general'
      else if (isPavilion) tier = 'vip'
      else if (p.premiumStands.includes(s)) tier = 'premium'
      else if (p.enclosureStands.includes(s)) tier = 'enclosure'
      else tier = 'standard'

      const id = `s${s + 1}${t === 0 ? 'l' : 'u'}`
      const name = isPavilion
        ? 'Pavilion Boxes'
        : t === 1
          ? `${standName} Upper`
          : `${standName} Enclosure`

      const rowList = []
      for (let r = 0; r < rows; r++) {
        const d = r * rowGap
        const slots = slotsAlongArc(c, start + d, startY + d, a0 + 0.01, a1 - 0.01, spacing)
        rowList.push(
          buildRow(id, r, slots, {
            aisleEvery: isPavilion ? 4 : p.aisleEvery,
            accessible: t === 0 && r === rows - 1 ? (n, of) => n <= 2 || n > of - 2 : undefined,
          }),
        )
      }
      const inner = { rx: start - 8, ry: startY - 8 }
      const outer = { rx: start + (rows - 1) * rowGap + 8, ry: startY + (rows - 1) * rowGap + 8 }
      const labelR = (inner.rx + outer.rx) / 2
      const labelRy = (inner.ry + outer.ry) / 2
      zones.push({
        id,
        name,
        tier,
        path: ringSegmentPath(c, inner, outer, a0, a1),
        standing: false,
        capacity: seatCount(rowList),
        level: (t + 1) as 1 | 2,
        labelAt: onEllipse(c, labelR, labelRy, mid),
        focus: c,
        rows: rowList,
      })
    }

    // A gate in the gap after each stand.
    const gA = mid + span / 2
    const gp = onEllipse(c, field.rx + outerR - 20, field.ry + outerR - 20, gA)
    assets.push({
      id: `gate-${s + 1}`,
      kind: 'gate',
      path: rectPath(gp.x - 9, gp.y - 9, 18, 18),
      label: `G${s + 1}`,
      labelAt: gp,
    })
  }

  return { id: meta.id, name: meta.name, kind: 'stadium', bounds: { w, h }, assets, zones }
}
