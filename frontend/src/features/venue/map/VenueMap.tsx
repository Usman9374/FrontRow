// The 2D venue map (ROADMAP §3). Zoomed out: zones as glowing tier shapes you can click
// to fly into. Zoomed in past the threshold: every seat, drawn by drawSeats, with pick-N
// previews, the no-orphan rule and live changes.

import Konva from 'konva'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Group, Layer, Path, Shape, Stage, Text } from 'react-konva'
import { Icon } from '@/components/Icon'
import type { TierKey } from '@/components/tiers'
import { MAX_PER_ORDER, pickableSeats, planPick } from '@/features/booking/rules'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import { useReducedMotion } from '@/motion/useReducedMotion'
import type { Seat, SeatStatus, VenueLayout, Zone, ZoneCount } from '../types'
import { drawSeats, FLASH_MS } from './drawSeats'
import { buildIndex, hitSeat, nearestSeat, type Box } from './mapIndex'
import { MapTooltip } from './MapTooltip'
import { Minimap } from './Minimap'
import { alpha, mix, useMapPalette } from './palette'
import { useCamera, type Size } from './useCamera'

export interface VenueMapProps {
  layout: VenueLayout
  /** Non-available seats only. */
  status: Map<string, SeatStatus>
  zoneCounts: Record<string, ZoneCount>
  priceOf: (tier: TierKey) => number | undefined
  tierName: (tier: TierKey) => string
  selected: Set<string>
  flashes: Map<string, number>
  highlightTier: TierKey | null
  groupSize: number
  /** Tickets still allowed in this order. */
  room: number
  onPick: (seats: Seat[]) => void
  onUnpick: (seat: Seat) => void
  onStanding: (zone: Zone) => void
  /** When set, picking is refused with this message (e.g. signed out). */
  pickBlocked?: string | null
  /** Zoom to this zone once the map has a size (e.g. after the 3D fly-in). */
  initialZone?: string | null
  className?: string
}

type Hover =
  | { kind: 'seat'; i: number; zi: number; px: number; py: number }
  | { kind: 'zone'; zi: number; px: number; py: number }
  | null

export function VenueMap(props: VenueMapProps) {
  const {
    layout,
    status,
    zoneCounts,
    priceOf,
    tierName,
    selected,
    flashes,
    highlightTier,
    groupSize,
    room,
    onPick,
    onUnpick,
    onStanding,
    pickBlocked,
    initialZone,
    className,
  } = props
  const pal = useMapPalette()
  const reduced = useReducedMotion()
  const wrap = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const seatLayer = useRef<Konva.Layer>(null)
  // Measured before the first canvas paint, so the first frame is already fitted.
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width)
      const h = Math.round(e.contentRect.height)
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const ix = useMemo(() => buildIndex(layout), [layout])
  const zoneRects = useMemo(
    () =>
      layout.zones.map((z) => {
        const r = new Konva.Path({ data: z.path }).getSelfRect()
        return { x0: r.x, y0: r.y, x1: r.x + r.width, y1: r.y + r.height } as Box
      }),
    [layout],
  )
  // Where each zone's label goes: along the stand (tangent to its focus), sized to the
  // room the stand actually has, so curved stands don't print over their neighbours.
  const zoneLabels = useMemo(
    () =>
      layout.zones.map((z, zi) => {
        const r = zoneRects[zi]
        const at = z.labelAt ?? { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 }
        if (!z.focus || z.standing || !z.rows.length)
          return { at, rot: 0, w: r.x1 - r.x0, h: r.y1 - r.y0 }
        let rot = Math.atan2(at.y - z.focus.y, at.x - z.focus.x) + Math.PI / 2
        // Keep text upright.
        while (rot > Math.PI / 2) rot -= Math.PI
        while (rot < -Math.PI / 2) rot += Math.PI
        const tx = Math.cos(rot)
        const ty = Math.sin(rot)
        let u0 = Infinity
        let u1 = -Infinity
        let v0 = Infinity
        let v1 = -Infinity
        const [start, end] = ix.zoneRange[zi]
        for (let i = start; i < end; i++) {
          const dx = ix.xs[i] - at.x
          const dy = ix.ys[i] - at.y
          const u = dx * tx + dy * ty
          const v = -dx * ty + dy * tx
          if (u < u0) u0 = u
          if (u > u1) u1 = u
          if (v < v0) v0 = v
          if (v > v1) v1 = v
        }
        // Width: what's free on both sides of the anchor along the tangent.
        const w = 2 * Math.min(-u0, u1)
        return { at, rot: (rot * 180) / Math.PI, w, h: v1 - v0 }
      }),
    [layout, zoneRects, ix],
  )
  const assetAnchors = useMemo(
    () =>
      new Map(
        layout.assets.map((a) => {
          if (a.labelAt) return [a.id, a.labelAt] as const
          const r = new Konva.Path({ data: a.path }).getSelfRect()
          return [a.id, { x: r.x + r.width / 2, y: r.y + r.height / 2 }] as const
        }),
      ),
    [layout],
  )
  const seatR = useMemo(() => {
    const rs = ix.zoneR.filter((_, zi) => !layout.zones[zi].standing)
    return rs.length ? Math.min(...rs) : 4
  }, [ix, layout])
  const maxScale = 26 / seatR

  const { cam, fit, setCam, zoomAt, zoomToBox, fitAll } = useCamera(layout.bounds, size, maxScale)
  // Seats appear past 1.5× the fitted zoom, or sooner when they're already big enough.
  const seatScale = Math.min(fit.scale * 1.5, 2.5 / seatR)
  const seatsMode = ix.n > 0 && cam.scale >= seatScale * 0.999
  const s = cam.scale

  const view: Box = {
    x0: -cam.x / s,
    y0: -cam.y / s,
    x1: (size.w - cam.x) / s,
    y1: (size.h - cam.y) / s,
  }

  // Arrive zoomed on the stand the 3D view flew into.
  const arrived = useRef<string | null>(null)
  useEffect(() => {
    if (!initialZone || !size.w || arrived.current === initialZone) return
    const zi = layout.zones.findIndex((z) => z.id === initialZone)
    if (zi < 0 || layout.zones[zi].standing) return
    // Wait a frame so the camera has settled on the fitted view first.
    const t = window.setTimeout(() => {
      arrived.current = initialZone
      zoomToBox(zoneRects[zi], seatScale * 1.6)
    }, 80)
    return () => clearTimeout(t)
  }, [initialZone, size.w, layout, zoneRects, zoomToBox, seatScale])

  // ── Hover, preview and the rules ──────────────────────────────────────────
  const [hover, setHover] = useState<Hover>(null)
  const taken = useCallback((id: string) => status.has(id) || selected.has(id), [status, selected])

  const hoverZoneForDim = seatsMode && hover ? hover.zi : null
  const pickable = useMemo(() => {
    if (hoverZoneForDim === null || pickBlocked) return null
    const z = layout.zones[hoverZoneForDim]
    if (z.standing) return null
    return pickableSeats(z.rows, Math.min(groupSize, Math.max(room, 1)), taken)
  }, [hoverZoneForDim, layout, groupSize, room, taken, pickBlocked])

  const planFor = useCallback(
    (i: number) => {
      const ref = ix.refs[i]
      if (selected.has(ref.seat.id)) return { kind: 'mine' as const, ref }
      if (status.has(ref.seat.id)) return { kind: 'taken' as const, ref }
      if (pickBlocked) return { kind: 'blocked' as const, ref }
      return {
        kind: 'plan' as const,
        ref,
        result: planPick(ref.row, ref.si, groupSize, taken, room),
      }
    },
    [ix, selected, status, pickBlocked, groupSize, taken, room],
  )
  const plan = useMemo(
    () => (hover && hover.kind === 'seat' ? planFor(hover.i) : null),
    [hover, planFor],
  )

  const preview = useMemo(() => {
    if (!plan) return null
    if (plan.kind === 'plan') {
      const seats = plan.result.ok ? plan.result.seats : (plan.result.seats ?? [plan.ref.seat])
      return { ids: new Set(seats.map((x) => x.id)), ok: plan.result.ok }
    }
    if (plan.kind === 'mine' || plan.kind === 'blocked')
      return { ids: new Set([plan.ref.seat.id]), ok: plan.kind === 'mine' }
    return null
  }, [plan])

  // ── Seat drawing ──────────────────────────────────────────────────────────
  const drawState = useRef({
    ix,
    pal,
    view,
    scale: s,
    status,
    selected,
    preview,
    hovered: null as number | null,
    focusZone: hoverZoneForDim,
    pickable,
    highlightTier,
    flashes,
    now: 0,
    animate: !reduced,
  })
  drawState.current = {
    ix,
    pal,
    view,
    scale: s,
    status,
    selected,
    preview,
    hovered: hover?.kind === 'seat' ? hover.i : null,
    focusZone: hoverZoneForDim,
    pickable,
    highlightTier,
    flashes,
    now: performance.now(),
    animate: !reduced,
  }

  const sceneFunc = useCallback((context: Konva.Context) => {
    const d = drawState.current
    d.now = performance.now()
    drawSeats(context._context, d)
  }, [])

  useEffect(() => {
    seatLayer.current?.batchDraw()
  })

  const flashing = [...flashes.values()].some((t) => performance.now() - t < FLASH_MS)
  const animating = seatsMode && !reduced && (selected.size > 0 || flashing || seatR * s >= 3)
  useEffect(() => {
    if (!animating || !seatLayer.current) return
    let last = 0
    const anim = new Konva.Animation((frame) => {
      if (!frame || frame.time - last < 33) return false
      last = frame.time
    }, seatLayer.current)
    anim.start()
    return () => {
      anim.stop()
    }
  }, [animating])

  // ── Input ─────────────────────────────────────────────────────────────────
  const toWorld = (px: number, py: number) => ({ x: (px - cam.x) / s, y: (py - cam.y) / s })

  const [tip, setTip] = useState({ x: 0, y: 0 })
  const onMove = () => {
    const p = stageRef.current?.getPointerPosition()
    if (!p) return
    setTip(p)
    if (!seatsMode) return
    const w = toWorld(p.x, p.y)
    const i = hitSeat(ix, w.x, w.y)
    if (i !== null) {
      setHover({ kind: 'seat', i, zi: ix.refs[i].zi, px: p.x, py: p.y })
      return
    }
    const near = nearestSeat(ix, w.x, w.y, 40)
    setHover((h) => {
      if (near === null) return h?.kind === 'zone' && layout.zones[h.zi].standing ? h : null
      return { kind: 'zone', zi: ix.refs[near].zi, px: p.x, py: p.y }
    })
  }

  const onClick = () => {
    if (!seatsMode) return
    // Hit-test here rather than trusting hover state, which may not have rendered yet.
    const p = stageRef.current?.getPointerPosition()
    if (!p) return
    const w = toWorld(p.x, p.y)
    const i = hitSeat(ix, w.x, w.y)
    if (i === null) return
    const pl = planFor(i)
    if (pl.kind === 'mine') onUnpick(pl.ref.seat)
    else if (pl.kind === 'plan' && pl.result.ok) onPick(pl.result.seats)
    setHover({ kind: 'seat', i, zi: ix.refs[i].zi, px: p.x, py: p.y })
  }

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault()
    const p = stageRef.current?.getPointerPosition()
    const k = e.evt.ctrlKey ? 0.012 : 0.0018
    zoomAt(Math.exp(-e.evt.deltaY * k), p ?? undefined)
  }

  // Pinch: two fingers zoom around their midpoint.
  const pinch = useRef<{ d: number; c: { x: number; y: number } } | null>(null)
  const onTouchMove = (e: Konva.KonvaEventObject<TouchEvent>) => {
    const t = e.evt.touches
    if (t.length !== 2) return
    e.evt.preventDefault()
    stageRef.current?.stopDrag()
    const rect = wrap.current!.getBoundingClientRect()
    const a = { x: t[0].clientX - rect.left, y: t[0].clientY - rect.top }
    const b = { x: t[1].clientX - rect.left, y: t[1].clientY - rect.top }
    const d = Math.hypot(a.x - b.x, a.y - b.y)
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    if (pinch.current) {
      const prev = pinch.current
      setCam((cm) => {
        const scale = cm.scale * (d / prev.d)
        const wx = (prev.c.x - cm.x) / cm.scale
        const wy = (prev.c.y - cm.y) / cm.scale
        return { scale, x: c.x - wx * scale, y: c.y - wy * scale }
      })
    }
    pinch.current = { d, c }
  }

  const onKey = (e: React.KeyboardEvent) => {
    const pan = 80
    if (e.key === '+' || e.key === '=') zoomAt(1.4, undefined, true)
    else if (e.key === '-' || e.key === '_') zoomAt(1 / 1.4, undefined, true)
    else if (e.key === '0') fitAll()
    else if (e.key === 'ArrowLeft') setCam((c) => ({ ...c, x: c.x + pan }))
    else if (e.key === 'ArrowRight') setCam((c) => ({ ...c, x: c.x - pan }))
    else if (e.key === 'ArrowUp') setCam((c) => ({ ...c, y: c.y + pan }))
    else if (e.key === 'ArrowDown') setCam((c) => ({ ...c, y: c.y - pan }))
    else return
    e.preventDefault()
  }

  const zoneClick = (z: Zone, zi: number) => {
    if (z.standing) {
      onStanding(z)
      return
    }
    zoomToBox(zoneRects[zi], seatScale * 1.6)
  }

  // ── Render ────────────────────────────────────────────────────────────────
  const [hoverZoneId, setHoverZoneId] = useState<string | null>(null)
  const labelColor = pal.dark ? '#07080c' : '#ffffff'
  const soldOutFill = alpha(mix(pal.line, pal.inkDim, 0.3), 0.7)

  const tooltip = renderTooltip()

  function renderTooltip() {
    if (plan) {
      const { seat, zone, row } = plan.ref
      const price = priceOf(zone.tier)
      const head = (
        <div className="flex items-center gap-2">
          <span
            className="size-2.5 rounded-full"
            style={{ background: pal.tier[zone.tier], boxShadow: `0 0 8px ${pal.tier[zone.tier]}` }}
          />
          <span className="mono font-semibold">{seat.label}</span>
          {seat.accessible && <span className="text-xs text-ink-dim">♿ accessible</span>}
        </div>
      )
      const meta = (
        <p className="mt-0.5 text-xs text-ink-dim">
          Row {row.label} · {zone.name} · {tierName(zone.tier)}
          {price !== undefined && <span className="mono"> · {formatPrice(price)}</span>}
        </p>
      )
      if (plan.kind === 'taken')
        return {
          tone: 'default' as const,
          body: (
            <>
              {head}
              <p className="mt-0.5 text-xs text-ink-dim">
                {status.get(seat.id) === 'held'
                  ? 'Someone is holding this seat right now.'
                  : status.get(seat.id) === 'blocked'
                    ? 'Not on sale.'
                    : 'Sold.'}
              </p>
            </>
          ),
        }
      if (plan.kind === 'mine')
        return {
          tone: 'default' as const,
          body: (
            <>
              {head}
              {meta}
              <p className="mt-1 text-xs text-ink">Click to remove from your selection.</p>
            </>
          ),
        }
      if (plan.kind === 'blocked')
        return {
          tone: 'default' as const,
          body: (
            <>
              {head}
              {meta}
              <p className="mt-1 text-xs text-warn">{pickBlocked}</p>
            </>
          ),
        }
      const r = plan.result
      if (!r.ok)
        return {
          tone: 'error' as const,
          body: (
            <>
              {head}
              {meta}
              <p className="mt-1 text-xs text-err">{r.reason}</p>
            </>
          ),
        }
      if (r.seats.length > 1) {
        const total = (price ?? 0) * r.seats.length
        return {
          tone: 'default' as const,
          body: (
            <>
              <p className="mono font-semibold">
                {r.seats[0].label} – {r.seats[r.seats.length - 1].label}
              </p>
              <p className="mt-0.5 text-xs text-ink-dim">
                {r.seats.length} seats together · Row {row.label} · {zone.name}
              </p>
              {price !== undefined && (
                <p className="mono mt-1 text-sm font-semibold">{formatPrice(total)}</p>
              )}
            </>
          ),
        }
      }
      return {
        tone: 'default' as const,
        body: (
          <>
            {head}
            {meta}
          </>
        ),
      }
    }
    const zh =
      hover?.kind === 'zone' && layout.zones[hover.zi].standing
        ? hover
        : hoverZoneId && !seatsMode
          ? { zi: ix.zoneById.get(hoverZoneId)!, px: 0, py: 0, kind: 'zone' as const }
          : null
    if (!zh) return null
    const z = layout.zones[zh.zi]
    const left = zoneCounts[z.id]?.left ?? z.capacity
    const price = priceOf(z.tier)
    return {
      tone: 'default' as const,
      body: (
        <>
          <div className="flex items-center gap-2">
            <span
              className="size-2.5 rounded-full"
              style={{ background: pal.tier[z.tier], boxShadow: `0 0 8px ${pal.tier[z.tier]}` }}
            />
            <span className="font-semibold">{z.name}</span>
          </div>
          <p className="mt-0.5 text-xs text-ink-dim">
            {left > 0 ? (
              <>
                <span className="mono">{left.toLocaleString()}</span> left
              </>
            ) : (
              'Sold out'
            )}
            {price !== undefined && (
              <>
                {' '}
                · from <span className="mono">{formatPrice(price)}</span>
              </>
            )}
          </p>
          <p className="mt-1 text-xs text-ink">
            {z.standing ? 'Standing. Click to choose how many.' : 'Click to zoom in.'}
          </p>
        </>
      ),
    }
  }

  const canPickHere = plan?.kind === 'mine' || (plan?.kind === 'plan' && plan.result.ok)
  const cursor = canPickHere || (!seatsMode && hoverZoneId) ? 'pointer' : 'grab'

  return (
    <div
      ref={wrap}
      tabIndex={0}
      role="application"
      aria-label={`${layout.name} seat map. Use plus and minus to zoom, arrows to pan, 0 to fit.`}
      onKeyDown={onKey}
      className={cn(
        'relative h-full min-h-[420px] w-full touch-none overflow-hidden rounded-[var(--radius-card)] border border-line outline-none select-none focus-visible:ring-2 focus-visible:ring-brand',
        className,
      )}
      style={{
        cursor,
        background: `radial-gradient(70% 60% at 50% 45%, ${alpha(pal.ink, pal.dark ? 0.045 : 0.0)}, transparent 70%), var(--bg)`,
      }}
    >
      {size.w > 0 && (
        <Stage
          ref={stageRef}
          width={size.w}
          height={size.h}
          x={cam.x}
          y={cam.y}
          scaleX={s}
          scaleY={s}
          draggable
          onDragMove={(e) => {
            if (e.target !== stageRef.current) return
            setHover(null)
            setCam((c) => ({ ...c, x: e.target.x(), y: e.target.y() }))
          }}
          onDragEnd={(e) => {
            if (e.target !== stageRef.current) return
            setCam((c) => ({ ...c, x: e.target.x(), y: e.target.y() }))
          }}
          onWheel={onWheel}
          onMouseMove={onMove}
          onMouseLeave={() => {
            setHover(null)
            setHoverZoneId(null)
          }}
          onClick={onClick}
          onTap={onClick}
          onTouchMove={onTouchMove}
          onTouchEnd={() => (pinch.current = null)}
        >
          {/* Assets: field, pitch, stage, gates. Never sold, never hit-tested. */}
          <Layer listening={false}>
            {layout.assets.map((a) => {
              const isTable = a.id.startsWith('table-')
              const style =
                a.kind === 'field'
                  ? { fill: pal.field, stroke: pal.fieldLine, strokeWidth: 2 }
                  : a.kind === 'pitch'
                    ? { fill: pal.pitch }
                    : a.kind === 'stage'
                      ? { fill: pal.stage, stroke: alpha(pal.ink, 0.18), strokeWidth: 1.5 }
                      : a.kind === 'screen'
                        ? { fill: alpha(pal.ink, 0.35) }
                        : a.kind === 'gate'
                          ? { fill: pal.surface2, stroke: pal.line, strokeWidth: 1 }
                          : isTable
                            ? { fill: pal.surface2, stroke: pal.line, strokeWidth: 1 }
                            : {
                                stroke: pal.fieldLine,
                                strokeWidth: 1.5,
                                dash: [8, 6],
                              }
              return (
                <Path
                  key={a.id}
                  data={a.path}
                  {...style}
                  strokeScaleEnabled={a.kind === 'label' || a.kind === 'gate'}
                  perfectDrawEnabled={false}
                />
              )
            })}
            {layout.assets
              .filter((a) => a.label && (a.kind !== 'gate' || seatsMode))
              .map((a) => {
                const fontSize = Math.min(Math.max(11 / s, 9), 40)
                const w = 200 / Math.min(s, 1) + 200
                const at = assetAnchors.get(a.id)!
                return (
                  <Text
                    key={`${a.id}-label`}
                    x={at.x - w / 2}
                    y={at.y - fontSize / 2}
                    width={w}
                    align="center"
                    text={a.label!.toUpperCase()}
                    fontSize={fontSize}
                    fontFamily="Geist Variable, sans-serif"
                    fontStyle="600"
                    letterSpacing={fontSize * 0.12}
                    fill={a.kind === 'field' || a.kind === 'label' ? pal.fieldLine : pal.inkDim}
                    perfectDrawEnabled={false}
                  />
                )
              })}
          </Layer>

          {/* Zones: filled tier shapes when zoomed out, faint outlines under the seats. */}
          <Layer>
            {layout.zones.map((z, zi) => {
              const left = zoneCounts[z.id]?.left ?? z.capacity
              const soldOut = left <= 0
              const dimTier = highlightTier !== null && highlightTier !== z.tier
              const hovered = hoverZoneId === z.id
              const color = pal.tier[z.tier]
              const interactive = !seatsMode || z.standing
              const fill = soldOut
                ? soldOutFill
                : seatsMode && !z.standing
                  ? alpha(color, dimTier ? 0.02 : 0.07)
                  : hovered
                    ? mix(color, '#ffffff', 0.22)
                    : alpha(color, dimTier ? 0.18 : 0.86)
              return (
                <Path
                  key={z.id}
                  data={z.path}
                  fill={fill}
                  stroke={
                    hovered ? '#ffffff' : seatsMode ? alpha(color, dimTier ? 0.1 : 0.35) : undefined
                  }
                  strokeWidth={1.5}
                  strokeScaleEnabled={false}
                  shadowColor={color}
                  shadowBlur={hovered && !reduced ? 24 : 0}
                  shadowOpacity={0.7}
                  shadowForStrokeEnabled={false}
                  listening={interactive}
                  perfectDrawEnabled={false}
                  onMouseEnter={() => interactive && setHoverZoneId(z.id)}
                  onMouseLeave={() => setHoverZoneId((h) => (h === z.id ? null : h))}
                  onClick={(e) => {
                    e.cancelBubble = true
                    zoneClick(z, zi)
                  }}
                  onTap={(e) => {
                    e.cancelBubble = true
                    zoneClick(z, zi)
                  }}
                />
              )
            })}
            {layout.zones.map((z, zi) => {
              if (seatsMode && !z.standing) return null
              const L = zoneLabels[zi]
              const sw = L.w * s
              const sh = L.h * s
              if (sw < 60 || sh < 18) return null
              const at = L.at
              const left = zoneCounts[z.id]?.left ?? z.capacity
              const price = priceOf(z.tier)
              const name = Math.min(13, sh * 0.42) / s
              const sub = 10.5 / s
              const w = Math.min(sw - 10, 220) / s
              const dimTier = highlightTier !== null && highlightTier !== z.tier
              return (
                <Group
                  key={`${z.id}-label`}
                  x={at.x}
                  y={at.y}
                  rotation={L.rot}
                  listening={false}
                  opacity={dimTier ? 0.35 : 1}
                >
                  <Text
                    x={-w / 2}
                    y={sh > 34 ? -name * 1.05 : -name / 2}
                    width={w}
                    align="center"
                    text={z.name}
                    fontSize={name}
                    fontStyle="700"
                    fontFamily="Geist Variable, sans-serif"
                    fill={left > 0 ? labelColor : pal.inkDim}
                    wrap="none"
                    ellipsis
                    perfectDrawEnabled={false}
                  />
                  {sh > 34 && (
                    <Text
                      x={-w / 2}
                      y={name * 0.2}
                      width={w}
                      align="center"
                      text={
                        left <= 0
                          ? 'Sold out'
                          : price !== undefined && sw > 210
                            ? `${left.toLocaleString()} left · from ${formatPrice(price)}`
                            : `${left.toLocaleString()} left`
                      }
                      fontSize={sub}
                      fontFamily="JetBrains Mono Variable, monospace"
                      fill={left > 0 ? alpha(labelColor, 0.78) : pal.inkDim}
                      wrap="none"
                      ellipsis
                      perfectDrawEnabled={false}
                    />
                  )}
                </Group>
              )
            })}
          </Layer>

          {/* Seats: one custom shape, drawn straight to canvas. */}
          <Layer ref={seatLayer} listening={false} visible={seatsMode}>
            <Shape sceneFunc={sceneFunc} perfectDrawEnabled={false} listening={false} />
          </Layer>
        </Stage>
      )}

      {tooltip && (
        <MapTooltip x={tip.x} y={tip.y} bounds={size} tone={tooltip.tone}>
          {tooltip.body}
        </MapTooltip>
      )}

      {/* Controls */}
      <div className="absolute top-3 right-3 z-10 flex flex-col overflow-hidden rounded-xl border border-line bg-glass shadow-2 backdrop-blur-md">
        <MapButton label="Zoom in" onClick={() => zoomAt(1.5, undefined, true)}>
          <span className="text-lg leading-none">+</span>
        </MapButton>
        <MapButton label="Zoom out" onClick={() => zoomAt(1 / 1.5, undefined, true)}>
          <span className="text-lg leading-none">−</span>
        </MapButton>
        <MapButton label="Fit the whole venue" onClick={fitAll}>
          <Icon name="compass" size={17} />
        </MapButton>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden rounded-lg bg-glass px-2.5 py-1 text-xs text-ink-dim backdrop-blur-md sm:block">
        {seatsMode
          ? groupSize > 1
            ? `Picking ${groupSize} together · ${Math.max(0, room)} of ${MAX_PER_ORDER} left`
            : 'Click a seat to pick it'
          : 'Click a stand to zoom in · scroll to zoom · drag to pan'}
      </div>

      {/* The minimap only earns its space once you've zoomed in. */}
      {cam.scale > fit.scale * 1.15 && (
        <div className="absolute right-3 bottom-3 z-10 hidden md:block">
          <Minimap layout={layout} pal={pal} cam={cam} size={size} onMove={(c) => setCam(c)} />
        </div>
      )}
    </div>
  )
}

function MapButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-10 place-items-center text-ink-dim transition-colors hover:bg-surface-2 hover:text-ink focus-visible:bg-surface-2 focus-visible:outline-none [&+&]:border-t [&+&]:border-line"
    >
      {children}
    </button>
  )
}
