// Turns a VenueLayout (2D, layout units, y down) into 3D geometry (world units, y up).
// Layout x → world x, layout y → world z. Stands are raked: the top surface rises with
// distance from what the seats face (pitch, stage), so the same model gives a bowl for a
// stadium, a fan for a theatre and an almost flat floor for a hall.

import { BufferAttribute, BufferGeometry, Color, ShapeUtils, Vector2 } from 'three'
import type { Point, VenueKind, VenueLayout, Zone } from '../types'

/** The whole venue fits in about this many world units. */
const WORLD = 100

const SLOPE: Record<VenueKind, number> = {
  stadium: 0.42,
  arena: 0.36,
  theatre: 0.28,
  hall: 0.06,
  ground: 0,
}
const MAX_H = 22
const STANDING_H = 0.25
const BASE_H = 0.4

/** Parse the subset of SVG path data our generators write (M L H V Q Z) into polygons. */
export function pathPolygons(d: string): Point[][] {
  const out: Point[][] = []
  let cur: Point[] = []
  let x = 0
  let y = 0
  const tokens = d.match(/[MLHVQZmlhvqz]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? []
  let i = 0
  let cmd = ''
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    const t = tokens[i]
    if (/[a-zA-Z]/.test(t)) {
      cmd = t.toUpperCase()
      i++
      if (cmd === 'Z') {
        if (cur.length > 2) out.push(cur)
        cur = []
        continue
      }
    }
    switch (cmd) {
      case 'M':
        if (cur.length > 2) out.push(cur)
        x = num()
        y = num()
        cur = [{ x, y }]
        cmd = 'L'
        break
      case 'L':
        x = num()
        y = num()
        cur.push({ x, y })
        break
      case 'H':
        x = num()
        cur.push({ x, y })
        break
      case 'V':
        y = num()
        cur.push({ x, y })
        break
      case 'Q': {
        const cx = num()
        const cy = num()
        const ex = num()
        const ey = num()
        for (let k = 1; k <= 4; k++) {
          const t = k / 4
          const a = (1 - t) * (1 - t)
          const b = 2 * (1 - t) * t
          const c = t * t
          cur.push({ x: a * x + b * cx + c * ex, y: a * y + b * cy + c * ey })
        }
        x = ex
        y = ey
        break
      }
      default:
        i++
    }
  }
  if (cur.length > 2) out.push(cur)
  return out
}

const centroidOf = (pts: Point[]) => {
  let x = 0
  let y = 0
  for (const p of pts) {
    x += p.x
    y += p.y
  }
  return { x: x / pts.length, y: y / pts.length }
}

export interface ZoneMesh {
  zone: Zone
  zi: number
  geometry: BufferGeometry
  /** Centre of the stand's top surface, world units. */
  centre: [number, number, number]
  /** Highest point of the stand. */
  top: number
}

export interface VenueScene {
  /** Layout point → world [x, z]. */
  toWorld: (p: Point) => [number, number]
  /** Height of the raked seating surface at a layout point in a zone. */
  heightAt: (p: Point, zone: Zone) => number
  /** What the venue looks at (pitch or stage centre), world [x, y, z]. */
  focus: [number, number, number]
  zones: ZoneMesh[]
  assets: { id: string; kind: string; polys: [number, number][][] }[]
  radius: number
}

/** Build every stand's geometry. Colors are applied per vertex (darker low, brighter high). */
export function buildVenueScene(layout: VenueLayout, tierColor: (z: Zone) => string): VenueScene {
  const s = WORLD / Math.max(layout.bounds.w, layout.bounds.h)
  const cx = layout.bounds.w / 2
  const cy = layout.bounds.h / 2
  const toWorld = (p: Point): [number, number] => [(p.x - cx) * s, (p.y - cy) * s]

  // What the venue faces: a stage or pitch/field asset, else the middle.
  const focusAsset =
    layout.assets.find((a) => a.kind === 'stage') ??
    layout.assets.find((a) => a.kind === 'pitch') ??
    layout.assets.find((a) => a.kind === 'field')
  const venueFocus = focusAsset
    ? centroidOf(pathPolygons(focusAsset.path).flat())
    : { x: cx, y: cy }

  const slope = SLOPE[layout.kind]
  const zoneFocus = (z: Zone) => z.focus ?? venueFocus
  const dist = (p: Point, f: Point) => Math.hypot(p.x - f.x, p.y - f.y) * s

  const polysByZone = layout.zones.map((z) => pathPolygons(z.path))

  // One bowl for the whole venue: rake starts at the nearest seated edge to the action.
  let d0 = Infinity
  layout.zones.forEach((z, zi) => {
    if (z.standing) return
    const f = zoneFocus(z)
    for (const poly of polysByZone[zi]) for (const p of poly) d0 = Math.min(d0, dist(p, f))
  })
  if (!Number.isFinite(d0)) d0 = 0

  const heightAt = (p: Point, z: Zone) =>
    z.standing
      ? STANDING_H
      : Math.min(MAX_H, BASE_H + Math.max(0, dist(p, zoneFocus(z)) - d0) * slope)

  const zones: ZoneMesh[] = layout.zones.map((zone, zi) => {
    const polys = polysByZone[zi]
    const pos: number[] = []
    const col: number[] = []
    const base = new Color(tierColor(zone))
    const low = base.clone().multiplyScalar(0.35)
    let top = 0
    const hs = polys.map((poly) => poly.map((p) => heightAt(p, zone)))
    const hMax = Math.max(STANDING_H, ...hs.flat())
    const tint = (h: number) => {
      const c = low.clone().lerp(base, 0.55 + 0.45 * Math.min(1, h / Math.max(hMax, 1e-3)))
      return [c.r, c.g, c.b]
    }
    const push = (x: number, y: number, z: number, c: number[]) => {
      pos.push(x, y, z)
      col.push(...c)
    }

    polys.forEach((poly, pi) => {
      const w = poly.map(toWorld)
      const h = hs[pi]
      top = Math.max(top, ...h)
      // Top surface.
      const contour = w.map(([x, z]) => new Vector2(x, z))
      if (ShapeUtils.isClockWise(contour)) {
        contour.reverse()
        w.reverse()
        h.reverse()
      }
      for (const [a, b, c] of ShapeUtils.triangulateShape(contour, [])) {
        // Wind so the normal points up (+y) in a y-up, z-toward-viewer world.
        for (const k of [a, c, b]) push(w[k][0], h[k], w[k][1], tint(h[k]))
      }
      // Walls down to the ground.
      const wall = low.clone().multiplyScalar(0.8)
      const wc = [wall.r, wall.g, wall.b]
      for (let k = 0; k < w.length; k++) {
        const j = (k + 1) % w.length
        const [x0, z0] = w[k]
        const [x1, z1] = w[j]
        push(x0, 0, z0, wc)
        push(x1, 0, z1, wc)
        push(x1, h[j], z1, wc)
        push(x0, 0, z0, wc)
        push(x1, h[j], z1, wc)
        push(x0, h[k], z0, wc)
      }
    })

    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()

    const c = zone.labelAt ?? centroidOf(polys.flat())
    const [wx, wz] = toWorld(c)
    return { zone, zi, geometry, centre: [wx, heightAt(c, zone), wz], top }
  })

  const assets = layout.assets
    .filter((a) => a.path && a.kind !== 'label')
    .map((a) => ({
      id: a.id,
      kind: a.kind,
      polys: pathPolygons(a.path).map((p) => p.map(toWorld)),
    }))

  const [fx, fz] = toWorld(venueFocus)
  const radius = (Math.hypot(layout.bounds.w, layout.bounds.h) * s) / 2
  return { toWorld, heightAt, focus: [fx, 0.5, fz], zones, assets, radius }
}
