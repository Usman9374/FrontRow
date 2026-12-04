// /events/:id — the poster grows out of the card (shared layout), then info, live tier
// prices, a small venue preview and the "Pick seats" call to action.

import { motion } from 'motion/react'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ApiError } from '@/api/client'
import { useEvent } from '@/api/events'
import { useEventLayout } from '@/api/venues'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { CATEGORY } from '@/components/categories'
import { Poster } from '@/components/EventCard'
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
  const ended = event.data?.status === 'COMPLETED'
  const layout = useEventLayout(event.data ? id : undefined)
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

  return (
    <div className="pb-28 md:pb-0">
      {/* Poster header: same layoutId as the card's poster, so it grows into place. */}
      <div className="relative h-64 sm:h-[22rem]">
        {e ? (
          <Poster
            hue={e.posterHue}
            image={e.posterUrl}
            category={e.category}
            layoutId={reduced ? undefined : `poster-${e.id}`}
          />
        ) : (
          <Skeleton className="h-full w-full rounded-none" />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-bg/20 to-bg" />
      </div>

      <Container className="relative -mt-28 sm:-mt-32">
        <Link
          to="/events"
          className="mb-3 inline-flex items-center gap-1 text-xs text-ink-dim hover:text-ink"
        >
          <Icon name="chevron-right" size={14} className="rotate-180" /> All events
        </Link>

        {e ? (
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="min-w-0 max-w-3xl">
              <Reveal>
                <p className="mono mb-3 text-xs tracking-[0.18em] text-brand uppercase">
                  {formatDate(e.startsAt)} · {formatTime(e.startsAt)}
                </p>
              </Reveal>
              <Reveal delay={0.05}>
                <h1 className="text-[clamp(2.2rem,6vw,4rem)] leading-[0.95] font-bold text-balance">
                  {e.title}
                </h1>
              </Reveal>
              <Reveal delay={0.1}>
                <p className="mt-3 text-lg text-ink-dim">{e.subtitle}</p>
              </Reveal>
            </div>
            {ended ? (
              <Reveal delay={0.15}>
                <Badge tone="neutral" dot className="h-8 px-3 text-sm">
                  This event has ended
                </Badge>
              </Reveal>
            ) : (
              <Reveal delay={0.15} className="flex items-center gap-3 max-md:hidden">
                <HeartButton eventId={e.id} size="lg" />
                {soldOut ? (
                  <Badge tone="err" dot className="h-11 px-4 text-sm">
                    Sold out
                  </Badge>
                ) : (
                  <Button size="lg" onClick={() => navigate(seatsHref)}>
                    Pick seats <Icon name="arrow" size={18} />
                  </Button>
                )}
              </Reveal>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-14 w-2/3" />
            <Skeleton className="h-5 w-1/3" />
          </div>
        )}

        {e && (
          <Stagger className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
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
                  label: ended ? 'Attendance' : 'Tickets left',
                  value: ended
                    ? `${(e.capacity - e.seatsLeft).toLocaleString()} of ${e.capacity.toLocaleString()}`
                    : `${e.seatsLeft.toLocaleString()} of ${e.capacity.toLocaleString()}`,
                },
              ] as { icon: IconName; label: string; value: string }[]
            ).map((it, i) => (
              <StaggerItem key={it.label} index={i}>
                <div className="h-full rounded-2xl border border-line bg-surface p-4">
                  <div className="flex items-center gap-2 text-xs text-ink-dim">
                    <Icon name={it.icon} size={16} /> {it.label}
                  </div>
                  <p className="mt-2 font-medium">{it.value}</p>
                </div>
              </StaggerItem>
            ))}
          </Stagger>
        )}

        {e?.description && (
          <Reveal className="mt-10 max-w-3xl">
            <h2 className="mb-3 text-2xl font-semibold">About this event</h2>
            <p className="leading-relaxed whitespace-pre-line text-ink-dim">{e.description}</p>
          </Reveal>
        )}

        <div className="mt-12 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <section aria-labelledby="tickets-h">
            <h2 id="tickets-h" className="mb-4 text-2xl font-semibold">
              Tickets
            </h2>
            <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
              {e
                ? [...e.tiers]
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
                            'flex items-center gap-4 border-b border-line px-4 py-3.5 transition-colors last:border-b-0',
                            hoverTier === t.tierKey && 'bg-surface-2',
                          )}
                        >
                          <TierChip tier={t.tierKey} label={t.name} />
                          <div className="ml-auto text-right">
                            <p className="mono font-semibold">{formatPrice(t.price)}</p>
                            <p className="mono text-xs text-ink-dim">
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
                    <div key={i} className="border-b border-line px-4 py-4 last:border-b-0">
                      <Skeleton className="h-6 w-full" />
                    </div>
                  ))}
            </div>
            {live.ready && !ended && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-dim">
                <span className="size-1.5 animate-pulse rounded-full bg-ok" /> Live availability
              </p>
            )}
          </section>

          <section aria-labelledby="venue-h">
            <div className="mb-4 flex items-end justify-between">
              <h2 id="venue-h" className="text-2xl font-semibold">
                The venue
              </h2>
              {e && !ended && (
                <Link to={seatsHref} className="text-sm text-brand hover:underline">
                  Open seat map →
                </Link>
              )}
            </div>
            <Link
              to={ended ? '#' : seatsHref}
              aria-label="Open the seat map"
              aria-disabled={ended || undefined}
              onClick={(ev) => ended && ev.preventDefault()}
              className={cn(
                'group relative block overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface p-4 transition-colors',
                ended ? 'cursor-default' : 'hover:border-brand/50',
              )}
            >
              {!ended && (
                <Badge tone="brand" className="absolute right-3 bottom-3 z-10">
                  Open seat map
                </Badge>
              )}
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

        {e && <Reviews eventId={e.id} ended={ended} />}
      </Container>

      {/* Mobile: the CTA stays in reach. Portaled: the page transition's transform would
          otherwise pin this "fixed" bar to the page instead of the screen. */}
      {e &&
        !ended &&
        createPortal(
          <div className="glass fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-3 border-t border-line/70 px-4 py-3 md:hidden">
            <div className="mr-auto">
              <p className="text-xs text-ink-dim">from</p>
              <p className="mono font-semibold">{formatPrice(e.priceFrom)}</p>
            </div>
            <HeartButton eventId={e.id} />
            {soldOut ? (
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
            stroke="var(--bg)"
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
