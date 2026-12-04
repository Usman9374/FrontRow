// /me/tickets — the wallet: upcoming, past and cancelled tickets, grouped by event.
// /me/tickets/:code — one ticket, big, with the QR and add-to-calendar.

import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMyTickets, useTicket } from '@/api/booking'
import type { Ticket } from '@/api/schemas'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { Icon } from '@/components/Icon'
import { Container, PageHeader } from '@/components/PageHeader'
import { EmptyState, ErrorState } from '@/components/States'
import { Tabs } from '@/components/Tabs'
import { downloadIcs, googleCalendarUrl } from '@/features/tickets/calendar'
import { TicketCard } from '@/features/tickets/TicketCard'
import { WalletNav } from '@/features/tickets/WalletNav'
import { formatDate, formatTime } from '@/lib/format'
import { Reveal, Stagger, StaggerItem } from '@/motion/primitives'

type Filter = 'upcoming' | 'past' | 'cancelled'

const started = (t: Ticket) => new Date(t.event.startsAt).getTime() <= Date.now()

function bucket(t: Ticket): Filter {
  if (t.status === 'CANCELLED') return 'cancelled'
  if (t.status === 'USED' || started(t)) return 'past'
  return 'upcoming'
}

export function WalletPage() {
  const tickets = useMyTickets()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<Filter>('upcoming')

  const counts = useMemo(() => {
    const c = { upcoming: 0, past: 0, cancelled: 0 }
    for (const t of tickets.data?.items ?? []) c[bucket(t)]++
    return c
  }, [tickets.data])

  // One group per event, soonest first (past: most recent first).
  const groups = useMemo(() => {
    const list = (tickets.data?.items ?? []).filter((t) => bucket(t) === filter)
    const map = new Map<number, Ticket[]>()
    for (const t of list) map.set(t.event.id, [...(map.get(t.event.id) ?? []), t])
    const out = [...map.values()]
    return filter === 'past' ? out.reverse() : out
  }, [tickets.data, filter])

  return (
    <Container className="pb-24">
      <PageHeader eyebrow="Wallet" title="My tickets" actions={<WalletNav />} />

      <Tabs
        value={filter}
        onValueChange={(v) => setFilter(v as Filter)}
        items={(['upcoming', 'past', 'cancelled'] as const).map((f) => ({
          value: f,
          label: (
            <span className="flex items-center gap-1.5 capitalize">
              {f}
              <span className="mono text-xs text-ink-dim">{counts[f]}</span>
            </span>
          ),
        }))}
      />

      <div className="mt-8">
        {tickets.isError ? (
          <ErrorState
            title="Couldn't load your tickets"
            body={(tickets.error as Error).message}
            action={<Button onClick={() => tickets.refetch()}>Try again</Button>}
          />
        ) : tickets.isPending ? (
          <div className="grid gap-5 lg:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-52 w-full rounded-[22px]" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <EmptyState
            icon="ticket"
            title={
              filter === 'upcoming'
                ? 'No upcoming tickets'
                : filter === 'past'
                  ? 'No past events yet'
                  : 'Nothing cancelled'
            }
            body={
              filter === 'upcoming'
                ? 'Pick your seats for something good and your QR tickets will land here.'
                : undefined
            }
            action={
              filter === 'upcoming' ? (
                <Button onClick={() => navigate('/events')}>Find an event</Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-12">
            {groups.map((g) => {
              const e = g[0].event
              return (
                <section key={e.id} aria-label={e.title}>
                  <Reveal className="mb-4 flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <p className="mono text-xs tracking-wider text-brand uppercase">
                        {formatDate(e.startsAt)} · {formatTime(e.startsAt)}
                      </p>
                      <h2 className="mt-1 text-2xl font-semibold">{e.title}</h2>
                      <p className="text-sm text-ink-dim">
                        {e.venueName}, {e.city} · {g.length} ticket{g.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {filter === 'past' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => navigate(`/events/${e.id}#reviews`)}
                        >
                          <Icon name="sparkle" size={14} /> Write a review
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => navigate(`/events/${e.id}`)}>
                        Event page
                      </Button>
                    </div>
                  </Reveal>
                  <Stagger className="grid gap-5 lg:grid-cols-2">
                    {g.map((t, i) => (
                      <StaggerItem key={t.id} index={i}>
                        <Link
                          to={`/me/tickets/${t.code}`}
                          aria-label={`Open ticket ${t.seatLabel ?? 'standing'} ${t.code}`}
                          className="block rounded-[22px] transition-transform duration-200 hover:-translate-y-1"
                        >
                          <TicketCard ticket={t} />
                        </Link>
                      </StaggerItem>
                    ))}
                  </Stagger>
                </section>
              )
            })}
          </div>
        )}
      </div>
    </Container>
  )
}

export function TicketDetailPage() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const ticket = useTicket(code)
  const t = ticket.data

  if (ticket.isError)
    return (
      <Container size="3xl" className="pt-12">
        <ErrorState
          title="Ticket not found"
          body={(ticket.error as Error).message}
          action={<Button onClick={() => navigate('/me/tickets')}>Back to my tickets</Button>}
        />
      </Container>
    )

  const past = t && (t.status === 'USED' || started(t))

  return (
    <Container size="5xl" className="pt-6 pb-28">
      <Link
        to="/me/tickets"
        className="mb-6 inline-flex items-center gap-1 text-xs text-ink-dim hover:text-ink"
      >
        <Icon name="chevron-right" size={14} className="rotate-180" /> My tickets
      </Link>
      {!t ? (
        <Skeleton className="h-80 w-full rounded-[22px]" />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
          <Reveal>
            <TicketCard ticket={t} size="lg" tilt />
            <p className="mt-4 text-center text-xs text-ink-dim">
              {t.status === 'VALID'
                ? 'Show this QR at the gate. Turn your screen brightness up.'
                : t.status === 'USED'
                  ? `Scanned at the gate${t.usedAt ? ` on ${formatDate(t.usedAt)}, ${formatTime(t.usedAt)}` : ''}.`
                  : 'This ticket was cancelled and will not scan.'}
            </p>
          </Reveal>

          <Reveal delay={0.08} className="space-y-4">
            <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-ink-dim">Status</span>
                <Badge
                  tone={t.status === 'VALID' ? 'ok' : t.status === 'USED' ? 'neutral' : 'err'}
                  dot
                >
                  {t.status === 'VALID' ? 'Valid' : t.status === 'USED' ? 'Used' : 'Cancelled'}
                </Badge>
              </div>
              <dl className="mt-4 space-y-2 text-sm">
                {[
                  ['Holder', t.holderName],
                  ['Booking', t.bookingRef],
                  ['Ticket', t.code],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt className="text-ink-dim">{k}</dt>
                    <dd className="mono truncate">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {t.status === 'VALID' && !past && (
              <div className="space-y-2">
                <Button className="w-full" variant="secondary" onClick={() => downloadIcs(t)}>
                  <Icon name="calendar" size={16} /> Add to calendar (.ics)
                </Button>
                <a
                  href={googleCalendarUrl(t)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-10 items-center justify-center gap-2 rounded-xl border border-line text-sm font-medium transition-colors hover:bg-surface-2"
                >
                  Google Calendar <Icon name="arrow" size={14} />
                </a>
              </div>
            )}
            {past && t.status !== 'CANCELLED' && (
              <Button className="w-full" onClick={() => navigate(`/events/${t.event.id}#reviews`)}>
                <Icon name="sparkle" size={16} /> Write a review
              </Button>
            )}
            <Button className="w-full" variant="ghost" onClick={() => navigate('/me/bookings')}>
              View booking
            </Button>
          </Reveal>
        </div>
      )}
    </Container>
  )
}
