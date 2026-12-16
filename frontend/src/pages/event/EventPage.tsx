// /events/:id — the poster grows out of the card (shared layout), then info, live tier
// prices, a small venue preview and the "Pick seats" call to action.

import { motion } from 'motion/react'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ApiError } from '@/api/client'
import {
  AGE_LABEL,
  EVENT_TYPE_LABEL,
  FACILITY_LABEL,
  REFUND_LABEL,
  type Event,
} from '@/api/schemas'
import { useEvent, useEvents } from '@/api/events'
import { useEventLayout } from '@/api/venues'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { CATEGORY } from '@/components/categories'
import { EventCard, Poster } from '@/components/EventCard'
import { Icon, type IconName } from '@/components/Icon'
import { Container } from '@/components/PageHeader'
import { ErrorState } from '@/components/States'
import { TierChip } from '@/components/TierChip'
import { TIERS, type TierKey } from '@/components/tiers'
import { HeartButton } from '@/features/favourites/HeartButton'
import { Reviews } from '@/features/reviews/Reviews'
import type { VenueLayout, ZoneCount } from '@/features/venue/types'
import { useSeatStatus } from '@/features/venue/useSeatStatus'
import { formatDate, formatPrice, formatTime } from '@/lib/format'
import { cn } from '@/lib/cn'
import { Reveal, Stagger, StaggerItem } from '@/motion/primitives'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { SectionHead } from '@/ui/Bubble'

const VENUE_KIND: Record<VenueLayout['kind'], string> = {
  stadium: 'Stadium',
  arena: 'Arena',
  theatre: 'Theatre',
  ground: 'Open ground',
  hall: 'Hall',
}

export function EventPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const reduced = useReducedMotion()
  const location = useLocation()
  const event = useEvent(id)
  const cancelled = event.data?.status === 'CANCELLED'
  // Cancelled events read like ended ones: no seat map, no buying.
  const ended = event.data?.status === 'COMPLETED' || cancelled
  const paused = !!event.data?.salesPaused && !ended
  const layout = useEventLayout(event.data && !cancelled ? id : undefined)
  const live = useSeatStatus(id, undefined, !!event.data && !ended)
  const [hoverTier, setHoverTier] = useState<TierKey | null>(null)

  // Links like "Write a review" land on #reviews once the page has content.
  useEffect(() => {
    if (location.hash !== '#reviews' || !event.data) return
    const t = window.setTimeout(
      () => document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' }),
      400,
    )
    return () => clearTimeout(t)
  }, [location.hash, event.data])

  // Live "left" per tier = sum of its zones.
  const perTier = useMemo(() => {
    const out = new Map<TierKey, ZoneCount>()
    if (!layout.data || !live.ready) return out
    for (const z of layout.data.zones) {
      const c = live.zones[z.id]
      if (!c) continue
      const t = out.get(z.tier) ?? { left: 0, capacity: 0 }
      out.set(z.tier, { left: t.left + c.left, capacity: t.capacity + c.capacity })
    }
    return out
  }, [layout.data, live.ready, live.zones])

  if (event.isError) {
    const missing = event.error instanceof ApiError && event.error.status === 404
    return (
      <Container className="pt-10">
        <ErrorState
          title={missing ? 'Event not found' : 'Couldn’t load this event'}
          body={(event.error as Error).message}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {!missing && <Button onClick={() => void event.refetch()}>Try again</Button>}
              <Button variant={missing ? 'primary' : 'outline'} onClick={() => navigate('/events')}>
                Back to events
              </Button>
            </div>
          }
        />
      </Container>
    )
  }

  const e = event.data
  const seatsHref = `/events/${id}/seats`
  const soldOut = !!e && !ended && e.seatsLeft === 0
  const publicTiers = e ? e.tiers.filter((t) => t.visibility !== 'HIDDEN') : []

  const organizer = e?.organizerName ?? 'FrontRow Live'
  const initials = organizer
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
  const facts = e
    ? ([
        {
          icon: 'calendar',
          label: 'When',
          value: `${formatDate(e.startsAt)}, ${formatTime(e.startsAt)}`,
        },
        { icon: 'pin', label: 'Where', value: `${e.venueName}, ${e.city}` },
        {
          icon: CATEGORY[e.category].icon,
          label: 'What',
          value: `${CATEGORY[e.category].label} · ${VENUE_KIND[e.venueKind]}`,
        },
        {
          icon: 'ticket',
          label: cancelled ? 'Tickets' : ended ? 'Attendance' : 'Tickets left',
          value: cancelled
            ? 'All refunded'
            : ended
              ? `${(e.capacity - e.seatsLeft).toLocaleString()} of ${e.capacity.toLocaleString()}`
              : `${e.seatsLeft.toLocaleString()} of ${e.capacity.toLocaleString()}`,
        },
      ] as { icon: IconName; label: string; value: string }[])
    : []

  return (
    <div className="pb-28 md:pb-0">
      <Container>
        <Link
          to="/events"
          className="mb-3 inline-flex h-8 items-center gap-1 rounded-full pr-3 pl-2 text-sm text-ink-dim transition-colors hover:bg-surface hover:text-ink"
        >
          <Icon name="chevron-left" size={16} /> All events
        </Link>

        {/* Photo header: same layoutId as the card's photo, so it grows into place. */}
        <div className="relative h-[300px] overflow-hidden rounded-[var(--radius-panel)] shadow-2 sm:h-[430px]">
          {e ? (
            <Poster
              hue={e.posterHue}
              image={e.posterUrl}
              category={e.category}
              layoutId={reduced ? undefined : `poster-${e.id}`}
              compact
              large
            />
          ) : (
            <Skeleton className="h-full w-full rounded-none" />
          )}
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,rgb(0_0_0/0.78),rgb(0_0_0/0.15)_55%,transparent)]" />
          {e && (
            <div className="absolute inset-x-0 bottom-0 p-5 text-[#f4efe6] sm:p-8">
              <Reveal>
                <p className="mb-3 flex flex-wrap items-center gap-2 text-xs font-medium">
                  <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-surface px-2.5 text-ink">
                    <Icon name={CATEGORY[e.category].icon} size={13} />
                    {CATEGORY[e.category].label}
                  </span>
                  <span className="tracking-wide uppercase opacity-85">
                    {formatDate(e.startsAt)} · {formatTime(e.startsAt)} · {e.city}
                  </span>
                </p>
              </Reveal>
              <Reveal delay={0.05}>
                <h1 className="display max-w-4xl text-[clamp(2.4rem,6vw,4.6rem)] text-balance">
                  {e.title}
                </h1>
              </Reveal>
              <Reveal delay={0.1}>
                <p className="mt-2 text-base opacity-85 sm:text-lg">{e.subtitle}</p>
              </Reveal>
            </div>
          )}
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-5">
            {e ? (
              <Stagger className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                {facts.map((it, i) => (
                  <StaggerItem key={it.label} index={i}>
                    <div className="flex h-full items-start gap-3 rounded-2xl border border-line bg-surface p-3.5 shadow-1">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-dim">
                        <Icon name={it.icon} size={17} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs text-ink-dim">{it.label}</p>
                        <p className="text-sm leading-snug font-medium">{it.value}</p>
                      </div>
                    </div>
                  </StaggerItem>
                ))}
              </Stagger>
            ) : (
              <Skeleton className="h-20 w-full" />
            )}

            {cancelled && (
              <div className="flex items-start gap-3 rounded-2xl border border-err/30 bg-err/8 p-4 text-sm">
                <Icon name="alert" size={18} className="mt-0.5 shrink-0 text-err" />
                <div>
                  <p className="font-medium">This event has been cancelled</p>
                  <p className="text-ink-dim">
                    {e?.cancelReason ?? 'The organizer cancelled it.'} Ticket holders have been
                    refunded in full.
                  </p>
                </div>
              </div>
            )}
            {paused && (
              <div className="flex items-start gap-3 rounded-2xl border border-warn/30 bg-warn/8 p-4 text-sm">
                <Icon name="clock" size={18} className="mt-0.5 shrink-0 text-warn" />
                <div>
                  <p className="font-medium">Ticket sales are paused</p>
                  <p className="text-ink-dim">
                    The organizer has paused sales for now. Save the event and check back soon.
                  </p>
                </div>
              </div>
            )}

            {e?.description && (
              <Reveal className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-1 sm:p-6">
                <p className="text-[17px] leading-relaxed whitespace-pre-line">{e.description}</p>
                <Link
                  to={e.organizerId ? `/organizers/${e.organizerId}` : '#'}
                  className="group mt-5 flex items-center gap-3 border-t border-line pt-4"
                >
                  <span className="grid size-10 place-items-center rounded-full bg-deep text-sm font-semibold text-deep-ink">
                    {initials}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-ink-dim">Hosted by</p>
                    <p className="truncate text-sm font-semibold group-hover:underline">
                      {organizer}
                    </p>
                  </div>
                  {e.organizerId && (
                    <span className="ml-auto text-sm text-brand group-hover:underline">
                      More from them →
                    </span>
                  )}
                </Link>
              </Reveal>
            )}

            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
              <section
                aria-labelledby="tickets-h"
                className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-1"
              >
                <div className="mb-3 flex items-center justify-between">
                  <h2 id="tickets-h" className="text-xl font-semibold">
                    Tickets
                  </h2>
                  {live.ready && !ended && (
                    <span className="flex items-center gap-1.5 text-xs text-ink-dim">
                      <span className="size-1.5 animate-pulse rounded-full bg-ok" /> Live
                    </span>
                  )}
                </div>
                <div className="-mx-2">
                  {e
                    ? [...publicTiers]
                        .sort((a, b) => b.price - a.price)
                        .map((t) => {
                          const c = perTier.get(t.tierKey)
                          const pct = c ? c.left / Math.max(1, c.capacity) : null
                          return (
                            <div
                              key={t.tierKey}
                              onMouseEnter={() => setHoverTier(t.tierKey)}
                              onMouseLeave={() => setHoverTier(null)}
                              className={cn(
                                'flex items-center gap-4 rounded-xl px-2 py-2.5 transition-colors',
                                hoverTier === t.tierKey && 'bg-surface-2',
                              )}
                            >
                              <div className="min-w-0">
                                <TierChip tier={t.tierKey} label={t.name} />
                                {t.perks && (
                                  <p className="mt-1 pl-1 text-[11px] text-ink-dim">{t.perks}</p>
                                )}
                              </div>
                              <div className="ml-auto text-right">
                                <p className="mono text-sm font-semibold">{formatPrice(t.price)}</p>
                                <p className="mono text-[11px] text-ink-dim">
                                  {ended ? (
                                    'Sales closed'
                                  ) : c === undefined ? (
                                    '…'
                                  ) : c.left === 0 ? (
                                    <span className="text-err">Sold out</span>
                                  ) : (
                                    <span className={cn(pct !== null && pct < 0.15 && 'text-warn')}>
                                      {c.left.toLocaleString()} left
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>
                          )
                        })
                    : Array.from({ length: 4 }, (_, i) => (
                        <Skeleton key={i} className="mx-2 my-2 h-8" />
                      ))}
                </div>
              </section>

              <section aria-labelledby="venue-h">
                <Link
                  to={ended ? '#' : seatsHref}
                  aria-label="Open the seat map"
                  aria-disabled={ended || undefined}
                  onClick={(ev) => ended && ev.preventDefault()}
                  className={cn(
                    'group relative block h-full overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-1 transition-shadow',
                    ended ? 'cursor-default' : 'hover:shadow-2',
                  )}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <h2 id="venue-h" className="text-xl font-semibold">
                      The venue
                    </h2>
                    {!ended && (
                      <span className="text-sm font-medium text-brand group-hover:underline">
                        Seat map →
                      </span>
                    )}
                  </div>
                  {layout.isError ? (
                    <div className="grid aspect-[4/3] w-full place-items-center text-center text-sm text-ink-dim">
                      <div>
                        <p>Couldn’t load the venue map.</p>
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-3"
                          onClick={(ev) => {
                            ev.preventDefault()
                            void layout.refetch()
                          }}
                        >
                          Try again
                        </Button>
                      </div>
                    </div>
                  ) : layout.data ? (
                    <VenuePreview
                      layout={layout.data}
                      zones={live.zones}
                      highlight={hoverTier}
                      onHoverTier={setHoverTier}
                    />
                  ) : (
                    <Skeleton className="aspect-[4/3] w-full" />
                  )}
                </Link>
              </section>
            </div>

            {e?.details && <EventDetailsPanel event={e} />}

            {e && <Reviews eventId={e.id} ended={ended} />}
          </div>

          {/* Summary rail (from the cinema reference): poster, chips, price, one big CTA. */}
          <aside className="max-lg:hidden">
            <div className="sticky top-20 space-y-3">
              {e ? (
                <div className="rounded-[var(--radius-panel)] border border-line bg-surface p-5 shadow-2">
                  <div className="flex gap-3.5">
                    <div className="h-20 w-16 shrink-0 overflow-hidden rounded-xl">
                      <Poster hue={e.posterHue} image={e.posterUrl} category={e.category} compact />
                    </div>
                    <div className="min-w-0">
                      <p className="line-clamp-2 leading-snug font-semibold">{e.title}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-dim">
                          {CATEGORY[e.category].label}
                        </span>
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-dim">
                          {VENUE_KIND[e.venueKind]}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
                    <div className="flex size-12 shrink-0 flex-col items-center justify-center rounded-xl bg-brand text-brand-ink">
                      <span className="text-[10px] font-semibold uppercase">
                        {new Date(e.startsAt).toLocaleDateString('en-PK', { month: 'short' })}
                      </span>
                      <span className="text-lg leading-none font-semibold">
                        {new Date(e.startsAt).getDate()}
                      </span>
                    </div>
                    <div className="min-w-0 text-sm">
                      <p className="font-medium">
                        {new Date(e.startsAt).toLocaleDateString('en-PK', { weekday: 'long' })},{' '}
                        {formatTime(e.startsAt)}
                      </p>
                      <p className="truncate text-ink-dim">{e.venueName}</p>
                    </div>
                  </div>
                  <dl className="mt-4 space-y-2 text-sm">
                    <div className="flex justify-between">
                      <dt className="text-ink-dim">Tickets from</dt>
                      <dd className="mono font-semibold">{formatPrice(e.priceFrom)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ink-dim">Up to</dt>
                      <dd className="mono">{formatPrice(e.priceTo)}</dd>
                    </div>
                  </dl>
                  <div className="mt-5 flex items-center gap-2">
                    {ended ? (
                      <Badge tone="neutral" dot className="h-12 w-full justify-center text-sm">
                        {cancelled ? 'This event was cancelled' : 'This event has ended'}
                      </Badge>
                    ) : paused ? (
                      <Badge tone="warn" dot className="h-12 w-full justify-center text-sm">
                        Sales paused
                      </Badge>
                    ) : soldOut ? (
                      <Badge tone="err" dot className="h-12 w-full justify-center text-sm">
                        Sold out
                      </Badge>
                    ) : (
                      <Button
                        size="lg"
                        className="h-[52px] flex-1 justify-between shadow-2"
                        onClick={() => navigate(seatsHref)}
                      >
                        Pick seats
                        <span className="mono text-sm opacity-90">{formatPrice(e.priceFrom)}+</span>
                      </Button>
                    )}
                    {!ended && <HeartButton eventId={e.id} size="lg" />}
                  </div>
                </div>
              ) : (
                <Skeleton className="h-96 w-full rounded-[var(--radius-panel)]" />
              )}
            </div>
          </aside>
        </div>

        {e && <Related event={e} />}
      </Container>

      {/* Mobile: the CTA stays in reach, as a floating bubble above the nav pill. Portaled:
          the page transition's transform would otherwise pin it to the page. */}
      {e &&
        !ended &&
        createPortal(
          <div className="bubble fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-3 rounded-full py-2 pr-2 pl-5 lg:hidden">
            <div className="mr-auto">
              <p className="text-[11px] text-ink-dim">from</p>
              <p className="mono text-sm font-semibold">{formatPrice(e.priceFrom)}</p>
            </div>
            <HeartButton eventId={e.id} />
            {paused ? (
              <Badge tone="warn" dot className="h-10 px-3 text-sm">
                Sales paused
              </Badge>
            ) : soldOut ? (
              <Badge tone="err" dot className="h-10 px-3 text-sm">
                Sold out
              </Badge>
            ) : (
              <Button onClick={() => navigate(seatsHref)}>
                Pick seats <Icon name="arrow" size={16} />
              </Button>
            )}
          </div>,
          document.body,
        )}
    </div>
  )
}

/** More of the same kind of night. */
function Related({ event }: { event: { id: number; category: string } }) {
  const same = useEvents({ category: event.category, pageSize: 6 })
  const any = useEvents({ sort: 'popular', pageSize: 8 })
  const items = [...(same.data?.items ?? []), ...(any.data?.items ?? [])]
    .filter((x, i, arr) => x.id !== event.id && arr.findIndex((y) => y.id === x.id) === i)
    .slice(0, 4)
  if (!items.length) return null
  return (
    <section className="mt-12">
      <SectionHead title="You might like" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((x) => (
          <EventCard key={x.id} event={x} />
        ))}
      </div>
    </section>
  )
}

/** A light SVG drawing of the layout (no konva): zones in tier colors, sold-out zones grey. */
function VenuePreview({
  layout,
  zones,
  highlight,
  onHoverTier,
}: {
  layout: VenueLayout
  zones: Record<string, ZoneCount>
  highlight: TierKey | null
  onHoverTier: (t: TierKey | null) => void
}) {
  const { w, h } = layout.bounds
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="max-h-[420px] w-full"
      role="img"
      aria-label={`${layout.name} layout`}
    >
      {layout.assets
        .filter((a) => a.path && a.kind !== 'label' && a.kind !== 'gate')
        .map((a) => (
          <path
            key={a.id}
            d={a.path}
            fill={
              a.kind === 'field' || a.kind === 'pitch'
                ? 'color-mix(in oklab, var(--ok) 22%, var(--surface))'
                : 'var(--surface-2)'
            }
            stroke="var(--line)"
            strokeWidth={2}
          />
        ))}
      {layout.zones.map((z) => {
        const c = zones[z.id]
        const soldOut = c?.left === 0
        const dim = highlight !== null && highlight !== z.tier
        return (
          <motion.path
            key={z.id}
            d={z.path}
            fill={soldOut ? 'var(--line)' : TIERS[z.tier].color}
            stroke="var(--surface)"
            strokeWidth={3}
            animate={{ opacity: dim ? 0.2 : soldOut ? 0.5 : 0.9 }}
            transition={{ duration: 0.2 }}
            onMouseEnter={() => onHoverTier(z.tier)}
            onMouseLeave={() => onHoverTier(null)}
          >
            <title>
              {z.name}
              {c ? ` — ${c.left.toLocaleString()} left` : ''}
            </title>
          </motion.path>
        )
      })}
    </svg>
  )
}

/** Lineup, schedule, good-to-know, facilities, FAQs, policies, sponsors and photos. */
function EventDetailsPanel({ event: e }: { event: Event }) {
  const d = e.details!
  const v = e.venueInfo
  const know = [
    ['Age', AGE_LABEL[d.ageLimit]],
    ['Type', EVENT_TYPE_LABEL[d.eventType]],
    ['Language', d.languages.join(', ')],
    ['Gates open', d.doorsAt ? formatTime(d.doorsAt) : null],
    ['Dress code', d.dressCode],
    ['Refunds', REFUND_LABEL[d.refundPolicy]],
  ].filter(([, x]) => x) as [string, string][]
  const rules = [
    ['Allowed', d.allowed],
    ['Not allowed', d.prohibited],
    ['Parking', d.parking],
    ['Accessibility', d.accessibility],
  ].filter(([, x]) => x)
  return (
    <div className="space-y-5">
      {d.lineup.length > 0 && (
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-1">
          <h2 className="mb-3 text-xl font-semibold">Lineup</h2>
          <ul className="flex flex-wrap gap-2">
            {d.lineup.map((p) => (
              <li
                key={p.name + p.role}
                className={cn(
                  'rounded-2xl border px-3.5 py-2',
                  p.headliner ? 'border-brand/40 bg-brand/8' : 'border-line bg-surface-2',
                )}
              >
                <p className={cn('text-sm', p.headliner && 'font-semibold')}>{p.name}</p>
                {p.role && <p className="text-[11px] text-ink-dim">{p.role}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.sessions.length > 0 && (
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-1">
          <h2 className="mb-1 text-xl font-semibold">Schedule</h2>
          <p className="mb-3 text-sm text-ink-dim">One ticket gets you in on every day.</p>
          <ul className="grid gap-2 sm:grid-cols-3">
            {d.sessions.map((s) => (
              <li key={s.label} className="rounded-2xl bg-surface-2 p-3 text-sm">
                <p className="font-semibold">{s.label}</p>
                <p className="text-ink-dim">
                  {formatDate(s.startsAt)} · {formatTime(s.startsAt)}–{formatTime(s.endsAt)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-1">
        <h2 className="mb-3 text-xl font-semibold">Good to know</h2>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {know.map(([k, x]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-line py-1.5">
              <dt className="text-ink-dim">{k}</dt>
              <dd className="text-right font-medium">{x}</dd>
            </div>
          ))}
        </dl>
        {d.earlyBird && new Date(d.earlyBird.endsAt) > new Date() && (
          <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
            <Icon name="flame" size={13} /> Early-bird: {d.earlyBird.pct}% off until{' '}
            {formatDate(d.earlyBird.endsAt)}
          </p>
        )}
        {rules.length > 0 && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {rules.map(([k, x]) => (
              <div key={k}>
                <p className="text-xs font-semibold tracking-wide text-ink-dim uppercase">{k}</p>
                <p className="mt-1 text-sm">{x}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {v && (v.address || v.facilities.length > 0) && (
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-1">
          <h2 className="mb-1 text-xl font-semibold">Getting there</h2>
          {v.address && (
            <p className="flex items-center gap-1.5 text-sm">
              <Icon name="pin" size={14} /> {v.address}
            </p>
          )}
          {v.facilities.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {v.facilities.map((f) => (
                <span key={f} className="rounded-full bg-surface-2 px-2.5 py-1 text-xs">
                  ✓ {FACILITY_LABEL[f]}
                </span>
              ))}
            </div>
          )}
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            {v.gates && (
              <p>
                <span className="block text-xs text-ink-dim">Entry</span>
                {v.gates}
              </p>
            )}
            {v.transport && (
              <p>
                <span className="block text-xs text-ink-dim">Transport</span>
                {v.transport}
              </p>
            )}
          </div>
        </section>
      )}

      {d.faqs.length > 0 && (
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-1">
          <h2 className="mb-2 text-xl font-semibold">FAQs</h2>
          <div className="divide-y divide-line">
            {d.faqs.map((f) => (
              <details key={f.q} className="group py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium">
                  {f.q}
                  <Icon
                    name="chevron-down"
                    size={16}
                    className="shrink-0 transition-transform group-open:rotate-180"
                  />
                </summary>
                <p className="mt-2 text-sm text-ink-dim">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      )}

      {d.gallery.length > 0 && (
        <section>
          <h2 className="mb-3 text-xl font-semibold">Photos</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {d.gallery.map((src) => (
              <img
                key={src.slice(-40)}
                src={src}
                alt=""
                loading="lazy"
                className="aspect-square w-full rounded-2xl object-cover"
              />
            ))}
          </div>
        </section>
      )}

      {(d.sponsors.length > 0 || d.contactEmail || d.contactPhone || d.terms) && (
        <section className="grid gap-5 rounded-[var(--radius-card)] border border-line bg-surface p-5 text-sm shadow-1 sm:grid-cols-2">
          {d.sponsors.length > 0 && (
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink-dim uppercase">Sponsors</p>
              <p className="mt-1">{d.sponsors.map((x) => x.name).join(' · ')}</p>
            </div>
          )}
          {(d.contactEmail || d.contactPhone) && (
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink-dim uppercase">
                Questions?
              </p>
              <p className="mt-1">{[d.contactEmail, d.contactPhone].filter(Boolean).join(' · ')}</p>
            </div>
          )}
          {d.terms && <p className="text-xs text-ink-dim sm:col-span-2">{d.terms}</p>}
        </section>
      )}
    </div>
  )
}
