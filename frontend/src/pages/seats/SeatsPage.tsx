// /events/:id/seats — the first half of the business transaction: pick your exact seats
// on the live map. Opens on the 3D overview (when the device can), flies into a stand,
// then cross-fades to the 2D map zoomed on it. "Continue" holds the seats (POST /holds).

import { AnimatePresence, motion } from 'motion/react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError } from '@/api/client'
import { useEvent } from '@/api/events'
import { useEventLayout } from '@/api/venues'
import { Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { Icon } from '@/components/Icon'
import { ErrorState } from '@/components/States'
import { toast } from '@/components/toasts'
import { TIERS, type TierKey } from '@/components/tiers'
import { useSession } from '@/features/auth/session'
import { MAX_PER_ORDER } from '@/features/booking/rules'
import {
  GroupSizePicker,
  MobileSelectionBar,
  SelectionPanel,
} from '@/features/booking/SelectionPanel'
import { selectionCount, useSelection } from '@/features/booking/selection'
import { SeatGhosts, useSeatGhosts } from '@/features/booking/SeatGhost'
import { StandingDialog } from '@/features/booking/StandingDialog'
import { Legend } from '@/features/venue/map/Legend'
import { VenueMap } from '@/features/venue/map/VenueMap'
import type { Seat, SeatStatus, Zone } from '@/features/venue/types'
import { useSeatStatus } from '@/features/venue/useSeatStatus'
import { useCan3D } from '@/features/venue/three/canUse3D'
import { formatDate, formatTime } from '@/lib/format'
import { cn } from '@/lib/cn'
import { dur, ease } from '@/motion/tokens'

const Venue3D = lazy(() => import('@/features/venue/three/Venue3D'))
const SeatView3D = lazy(() =>
  import('@/features/venue/three/Venue3D').then((m) => ({ default: m.SeatView3D })),
)

function MapLoading({ label = 'Loading the venue…' }: { label?: string }) {
  return (
    <div className="grid h-full place-items-center rounded-[var(--radius-card)] border border-line bg-surface">
      <div className="flex flex-col items-center gap-3 text-ink-dim">
        <span className="size-8 animate-spin rounded-full border-2 border-current border-r-transparent" />
        <span className="text-sm">{label}</span>
      </div>
    </div>
  )
}

export function SeatsPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const event = useEvent(id)
  const layout = useEventLayout(id)
  const user = useSession((s) => s.user)
  const sel = useSelection()
  const [highlight, setHighlight] = useState<TierKey | null>(null)
  const [standingZone, setStandingZone] = useState<Zone | null>(null)
  const can3D = useCan3D()
  const [view, setView] = useState<'3d' | '2d'>(can3D ? '3d' : '2d')
  const [enterZone, setEnterZone] = useState<string | null>(null)
  const show3D = can3D && view === '3d'

  const setEvent = useSelection((s) => s.setEvent)
  useEffect(() => setEvent(id), [id, setEvent])

  // When someone else takes a seat in my selection, drop it and say so.
  // Seats in my own live hold show as held too: those are mine, not someone else's.
  const onChange = useCallback((changes: [string, SeatStatus][], first: boolean) => {
    const mine = new Set(useSelection.getState().hold?.seatIds ?? [])
    const gone = changes
      .filter(([sid, s]) => s !== 'available' && !mine.has(sid))
      .map(([sid]) => sid)
    const removed = useSelection.getState().dropSeats(gone)
    if (!removed.length) return
    const labels = removed.map((s) => s.label).join(', ')
    if (first)
      toast.info(
        `${removed.length === 1 ? 'Seat' : 'Seats'} ${labels} no longer available`,
        'They were taken while you were away, so we removed them.',
      )
    else
      toast.err(
        `${removed.length === 1 ? 'Seat' : 'Seats'} ${labels} just got taken`,
        'Someone else got there first, so we removed it from your selection.',
      )
  }, [])
  const live = useSeatStatus(id, onChange)

  const tiers = event.data?.tiers
  const priceOf = useCallback((t: TierKey) => tiers?.find((x) => x.tierKey === t)?.price, [tiers])
  const tierName = useCallback(
    (t: TierKey) => tiers?.find((x) => x.tierKey === t)?.name ?? TIERS[t].label,
    [tiers],
  )

  const selected = useMemo(() => new Set(sel.seats.map((s) => s.id)), [sel.seats])
  // My held seats are drawn as my selection, not as someone else's hold.
  const holdSeats = sel.hold?.eventId === id ? sel.hold.seatIds : null
  const status = useMemo(() => {
    if (!holdSeats?.length) return live.status
    const m = new Map(live.status)
    for (const sid of holdSeats) if (m.get(sid) === 'held') m.delete(sid)
    return m
  }, [live.status, holdSeats])
  const count = selectionCount(sel)
  const room = MAX_PER_ORDER - count

  const pickBlocked = !user
    ? 'Log in with a customer account to pick seats.'
    : user.role !== 'CUSTOMER'
      ? 'Only customer accounts can buy tickets.'
      : null

  const ghosts = useSeatGhosts()

  const onPick = (seats: Seat[]) => {
    const lay = layout.data!
    const picked = seats.map((s) => {
      const zone = lay.zones.find((z) => z.rows.some((r) => r.seats.includes(s)))!
      const row = zone.rows.find((r) => r.seats.includes(s))!
      return {
        id: s.id,
        label: s.label,
        row: row.label,
        zoneId: zone.id,
        zoneName: zone.name,
        tier: zone.tier,
      }
    })
    sel.addSeats(picked)
    ghosts.launch(picked.slice(0, room).map((p) => TIERS[p.tier].color))
  }

  const lastSeat = sel.seats.at(-1)
  const seatSpot = useMemo(() => {
    const lay = layout.data
    if (!lay || !lastSeat) return null
    const zone = lay.zones.find((z) => z.id === lastSeat.zoneId)
    const seat = zone?.rows
      .find((r) => r.label === lastSeat.row)
      ?.seats.find((x) => x.id === lastSeat.id)
    return zone && seat ? { zone, seat } : null
  }, [layout.data, lastSeat])

  if (event.isError || layout.isError)
    return (
      <div className="mx-auto max-w-3xl px-4 pt-12">
        <ErrorState
          title="Can't open the seat map"
          body={((event.error ?? layout.error) as Error).message}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {(event.error ?? layout.error) instanceof ApiError &&
              ((event.error ?? layout.error) as ApiError).status === 404 ? null : (
                <Button
                  onClick={() => {
                    if (event.isError) void event.refetch()
                    if (layout.isError) void layout.refetch()
                  }}
                >
                  Try again
                </Button>
              )}
              <Button variant="outline" onClick={() => navigate('/events')}>
                Back to events
              </Button>
            </div>
          }
        />
      </div>
    )

  const e = event.data
  const lay = layout.data
  const current = standingZone
    ? (sel.standing.find((s) => s.zoneId === standingZone.id)?.qty ?? 0)
    : 0

  return (
    <div className="mx-auto w-full max-w-[1500px] px-3 pt-4 pb-24 sm:px-6 lg:pb-8">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={`/events/${id}`}
            className="mb-1 inline-flex items-center gap-1 text-xs text-ink-dim hover:text-ink"
          >
            <Icon name="chevron-right" size={14} className="rotate-180" /> Event details
          </Link>
          {e ? (
            <>
              <h1 className="truncate text-2xl font-bold sm:text-3xl" title={e.title}>
                {e.title}
              </h1>
              <p className="mono mt-1 text-xs tracking-wide text-ink-dim uppercase">
                {formatDate(e.startsAt)} · {formatTime(e.startsAt)} · {e.venueName}
              </p>
            </>
          ) : (
            <>
              <Skeleton className="h-8 w-72" />
              <Skeleton className="mt-2 h-4 w-48" />
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {can3D && (
            <div
              className="flex rounded-full border border-line bg-surface p-1 text-sm"
              role="group"
              aria-label="Map view"
            >
              {(['3d', '2d'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  aria-pressed={view === v}
                  className={cn(
                    'mono rounded-full px-3 py-1 uppercase transition-colors',
                    view === v ? 'bg-deep text-deep-ink' : 'text-ink-dim hover:text-ink',
                  )}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
          {pickBlocked && (
            <div className="flex items-center gap-3 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
              <Icon name="lock" size={16} className="text-warn" />
              <span>{pickBlocked}</span>
              {!user && (
                <Button
                  size="sm"
                  onClick={() =>
                    navigate(`/login?next=${encodeURIComponent(`/events/${id}/seats`)}`)
                  }
                >
                  Log in
                </Button>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="relative h-[62dvh] min-h-[420px] lg:h-[calc(100dvh-180px)]">
          <AnimatePresence mode="wait" initial={false}>
            {show3D ? (
              <motion.div
                key="3d"
                className="absolute inset-0 overflow-hidden rounded-[var(--radius-card)] border border-line"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 1.04 }}
                transition={{ duration: dur.slow, ease: ease.out }}
              >
                {lay && e ? (
                  <Suspense fallback={<MapLoading label="Building the 3D venue…" />}>
                    <Venue3D
                      className="h-full w-full"
                      layout={lay}
                      zoneCounts={live.zones}
                      priceOf={priceOf}
                      tierName={tierName}
                      onEnterZone={(z) => {
                        setEnterZone(z.id)
                        setView('2d')
                        if (z.standing) setStandingZone(z)
                      }}
                    />
                  </Suspense>
                ) : (
                  <MapLoading />
                )}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
                  <p className="bg-surface rounded-full px-3 py-1.5 text-xs text-ink-dim">
                    Drag to orbit · click a stand to fly in
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="pointer-events-auto"
                    onClick={() => setView('2d')}
                  >
                    Skip to map <Icon name="arrow" size={14} />
                  </Button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="2d"
                className="absolute inset-0"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: dur.slow, ease: ease.out }}
              >
                {lay && live.ready && e ? (
                  <VenueMap
                    layout={lay}
                    status={status}
                    zoneCounts={live.zones}
                    priceOf={priceOf}
                    tierName={tierName}
                    selected={selected}
                    flashes={live.flashes}
                    highlightTier={highlight}
                    groupSize={sel.groupSize}
                    room={room}
                    onPick={onPick}
                    onUnpick={(s) => sel.removeSeat(s.id)}
                    onStanding={setStandingZone}
                    pickBlocked={pickBlocked}
                    initialZone={enterZone}
                  />
                ) : (
                  <MapLoading />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <aside className="space-y-4">
          <div className="space-y-5 rounded-[var(--radius-card)] border border-line bg-surface p-4">
            <GroupSizePicker />
            {lay && e ? (
              <Legend
                layout={lay}
                zoneCounts={live.zones}
                priceOf={priceOf}
                tierName={tierName}
                highlight={highlight}
                onHighlight={setHighlight}
              />
            ) : (
              <Skeleton className="h-48 w-full" />
            )}
          </div>
          <SelectionPanel priceOf={priceOf} blocked={pickBlocked} />
          {can3D && lay && seatSpot && (
            <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
              <div className="flex items-center justify-between px-4 pt-3 pb-2">
                <p className="text-sm font-semibold">View from your seat</p>
                <span className="mono text-xs text-ink-dim">{seatSpot.seat.label}</span>
              </div>
              <Suspense fallback={<div className="aspect-video animate-pulse bg-surface-2" />}>
                <SeatView3D
                  className="aspect-video w-full"
                  layout={lay}
                  seat={seatSpot.seat}
                  zone={seatSpot.zone}
                />
              </Suspense>
            </div>
          )}
          {live.error && (
            <p className="text-xs text-warn">Live updates paused: {live.error.message} Retrying…</p>
          )}
        </aside>
      </div>

      <MobileSelectionBar priceOf={priceOf} blocked={pickBlocked} />
      <SeatGhosts ghosts={ghosts.ghosts} done={ghosts.done} />

      <StandingDialog
        key={standingZone?.id ?? 'none'}
        zone={standingZone}
        count={standingZone ? live.zones[standingZone.id] : undefined}
        price={standingZone ? priceOf(standingZone.tier) : undefined}
        tierName={tierName}
        current={current}
        room={room}
        blocked={pickBlocked}
        onClose={() => setStandingZone(null)}
        onConfirm={(qty) => {
          const z = standingZone!
          sel.setStanding({ zoneId: z.id, zoneName: z.name, tier: z.tier }, qty)
          setStandingZone(null)
          if (qty > 0) toast.ok(`${qty} standing ticket${qty === 1 ? '' : 's'} added`, z.name)
        }}
      />
    </div>
  )
}
