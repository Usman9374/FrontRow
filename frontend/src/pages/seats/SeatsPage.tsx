// /events/:id/seats — the first half of the business transaction: pick your exact seats
// on the live map. (Holding them and checkout follow in phase 4.)

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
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
import { GroupSizePicker, SelectionPanel } from '@/features/booking/SelectionPanel'
import { selectionCount, useSelection } from '@/features/booking/selection'
import { StandingDialog } from '@/features/booking/StandingDialog'
import { Legend } from '@/features/venue/map/Legend'
import { VenueMap } from '@/features/venue/map/VenueMap'
import type { Seat, SeatStatus, Zone } from '@/features/venue/types'
import { useSeatStatus } from '@/features/venue/useSeatStatus'
import { formatDate, formatTime } from '@/lib/format'

export function SeatsPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const event = useEvent(id)
  const layout = useEventLayout(id)
  const user = useSession((s) => s.user)
  const sel = useSelection()
  const [highlight, setHighlight] = useState<TierKey | null>(null)
  const [standingZone, setStandingZone] = useState<Zone | null>(null)

  const setEvent = useSelection((s) => s.setEvent)
  useEffect(() => setEvent(id), [id, setEvent])

  // When someone else takes a seat in my selection, drop it and say so.
  const onChange = useCallback((changes: [string, SeatStatus][], first: boolean) => {
    const gone = changes.filter(([, s]) => s !== 'available').map(([sid]) => sid)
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
  const count = selectionCount(sel)
  const room = MAX_PER_ORDER - count

  const pickBlocked = !user
    ? 'Log in with a customer account to pick seats.'
    : user.role !== 'CUSTOMER'
      ? 'Only customer accounts can buy tickets.'
      : null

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
  }

  if (event.isError || layout.isError)
    return (
      <div className="mx-auto max-w-3xl px-4 pt-12">
        <ErrorState
          title="Can't open the seat map"
          body={((event.error ?? layout.error) as Error).message}
          action={<Button onClick={() => navigate('/events')}>Back to events</Button>}
        />
      </div>
    )

  const e = event.data
  const lay = layout.data
  const current = standingZone
    ? (sel.standing.find((s) => s.zoneId === standingZone.id)?.qty ?? 0)
    : 0

  return (
    <div className="mx-auto w-full max-w-[1500px] px-3 pt-4 pb-24 sm:px-6 md:pb-8">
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
              <h1 className="truncate text-2xl font-bold sm:text-3xl">{e.title}</h1>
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
        {pickBlocked && (
          <div className="flex items-center gap-3 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
            <Icon name="lock" size={16} className="text-warn" />
            <span>{pickBlocked}</span>
            {!user && (
              <Button
                size="sm"
                onClick={() => navigate(`/login?next=${encodeURIComponent(`/events/${id}/seats`)}`)}
              >
                Log in
              </Button>
            )}
          </div>
        )}
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="h-[62dvh] min-h-[420px] lg:h-[calc(100dvh-180px)]">
          {lay && live.ready && e ? (
            <VenueMap
              layout={lay}
              status={live.status}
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
            />
          ) : (
            <div className="grid h-full place-items-center rounded-[var(--radius-card)] border border-line bg-surface">
              <div className="flex flex-col items-center gap-3 text-ink-dim">
                <span className="size-8 animate-spin rounded-full border-2 border-current border-r-transparent" />
                <span className="text-sm">Loading the venue…</span>
              </div>
            </div>
          )}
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
          <SelectionPanel priceOf={priceOf} />
          {live.error && (
            <p className="text-xs text-warn">Live updates paused: {live.error.message} Retrying…</p>
          )}
        </aside>
      </div>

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
