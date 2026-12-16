import { motion } from 'motion/react'
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import type { Event } from '@/api/schemas'
import { useEvents } from '@/api/events'
import { Button } from '@/components/Button'
import { CATEGORY, CATEGORY_ORDER, photo, thumb } from '@/components/categories'
import {
  EventCard,
  EventCardSkeleton,
  EventRowSkeleton,
  availability,
} from '@/components/EventCard'
import { Icon } from '@/components/Icon'
import { Container } from '@/components/PageHeader'
import { ErrorState } from '@/components/States'
import { useSession } from '@/features/auth/session'
import { formatDate, formatPrice, formatTime } from '@/lib/format'
import { useSmoothScroll } from '@/lib/useSmoothScroll'
import { Reveal, Stagger, StaggerItem } from '@/motion/primitives'
import { springSoft } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { SectionHead } from '@/ui/Bubble'
import { DateStrip } from '@/ui/DateStrip'
import { Photo } from '@/ui/Photo'
import { HALFTONE, Wordmark } from '@/ui/Brand'

const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'

const dayKey = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Hero: headline and search on the left, a mosaic of real event photos on the right. */
function Hero({ events, total }: { events: Event[]; total?: number }) {
  const navigate = useNavigate()
  const signedIn = useSession((s) => !!s.user)
  const [q, setQ] = useState('')
  const lead = events.find((e) => e.category === 'concert') ?? events[0]
  const submit = (e: FormEvent) => {
    e.preventDefault()
    navigate(q.trim() ? `/events?q=${encodeURIComponent(q.trim())}` : '/events')
  }
  return (
    <Container>
      <section className="grid gap-4 lg:grid-cols-[1fr_1.08fr]">
        <div className="flex flex-col justify-between rounded-[var(--radius-panel)] border border-line bg-surface p-6 shadow-1 sm:p-9">
          <div>
            <Reveal>
              <p className="eyebrow flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-ok" />
                {total ? `${total} events on sale` : 'On sale now'}
              </p>
            </Reveal>
            <Reveal delay={0.05}>
              <h1 className="display mt-5 text-[clamp(3.2rem,7.2vw,6.2rem)]">
                Your next night out,
                <br />
                <em className="text-brand">front row.</em>
              </h1>
            </Reveal>
            <Reveal delay={0.1}>
              <p className="mt-4 text-[17px] text-ink-dim">Pick your seat. Get your QR. Go.</p>
            </Reveal>
          </div>
          <Reveal delay={0.15} className="mt-8">
            <form
              onSubmit={submit}
              className="flex h-14 items-center gap-2 rounded-full border border-line bg-bg p-1.5 pl-5 focus-within:border-line-strong"
            >
              <Icon name="search" size={18} className="shrink-0 text-ink-dim" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search artists, teams, venues…"
                aria-label="Search events"
                className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-faint"
              />
              <Button type="submit" className="h-11 px-5">
                Search
              </Button>
            </form>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {(['concert', 'cricket', 'nightlife', 'theatre', 'food'] as const).map((c) => (
                <Link
                  key={c}
                  to={`/events?category=${c}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] text-ink-dim transition-colors hover:border-line-strong hover:text-ink"
                >
                  <Icon name={CATEGORY[c].icon} size={14} />
                  {CATEGORY[c].label}
                </Link>
              ))}
              {!signedIn && USE_MOCKS && (
                <Link
                  to="/login"
                  className="ml-auto text-[13px] font-medium text-brand underline-offset-4 hover:underline"
                >
                  Try a demo account →
                </Link>
              )}
            </div>
          </Reveal>
        </div>

        <Reveal delay={0.08} y={20}>
          <div className="grid h-full min-h-[420px] grid-cols-[1.25fr_1fr] grid-rows-2 gap-4 max-sm:min-h-[340px]">
            <Link
              to={lead ? `/events/${lead.id}` : '/events'}
              className="group relative row-span-2 overflow-hidden rounded-[var(--radius-panel)] shadow-2"
            >
              <Photo
                src={lead?.posterUrl ?? photo('hero-concert')}
                className="absolute inset-0"
                imgClassName="transition-transform duration-[1200ms] ease-[var(--ease-out)] group-hover:scale-105"
                eager
              />
              <div className="absolute inset-0 bg-[linear-gradient(to_top,rgb(0_0_0/0.72),transparent_55%)]" />
              {lead && (
                <div className="absolute inset-x-0 bottom-0 p-5 text-[#f4efe6]">
                  <p className="text-xs font-medium tracking-wide uppercase opacity-80">
                    {formatDate(lead.startsAt)} · {lead.venueName}
                  </p>
                  <p className="mt-1 text-2xl leading-tight font-semibold tracking-tight">
                    {lead.title}
                  </p>
                  <span className="mt-3 inline-flex h-9 items-center gap-2 rounded-full bg-surface px-4 text-sm font-medium text-ink">
                    Get tickets · {formatPrice(lead.priceFrom)}
                    <Icon name="arrow" size={15} />
                  </span>
                </div>
              )}
            </Link>
            <div className="relative overflow-hidden rounded-[var(--radius-panel)] bg-[#0a0a0a] shadow-1">
              <img src={HALFTONE} alt="" className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(closest-side,rgb(10_10_10/0.85),transparent)] p-6 text-[#f4efe6]">
                <Wordmark className="h-auto w-[78%]" />
              </div>
            </div>
            <div className="relative overflow-hidden rounded-[var(--radius-panel)] shadow-1">
              <Photo src={photo('hero-cheer')} className="absolute inset-0" eager />
              <div className="absolute inset-x-3 bottom-3 flex items-center gap-2.5 rounded-2xl bg-surface p-2.5 shadow-2">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-mine-soft text-mine">
                  <Icon name="lock" size={17} />
                </span>
                <div className="min-w-0 text-ink">
                  <p className="truncate text-[13px] font-semibold">Seats held for 10:00</p>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </Container>
  )
}

/** "This week": the day pills, then that day's events as date-first rows. */
function ThisWeek({ events, loading }: { events: Event[]; loading: boolean }) {
  const first = useMemo(() => (events[0] ? dayKey(events[0].startsAt) : null), [events])
  const [day, setDay] = useState<string | null>(null)
  const active = day ?? first
  const dates = useMemo(() => events.map((e) => e.startsAt), [events])
  // That day first, then whatever comes next, so the panel is never half empty.
  const list = events.filter((e) => !active || dayKey(e.startsAt) >= active).slice(0, 6)
  return (
    <section className="rounded-[var(--radius-panel)] border border-line bg-surface p-5 shadow-1 sm:p-7">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold sm:text-[28px]">This week</h2>
        </div>
        <Link
          to={active ? `/events?from=${active}&to=${active}` : '/events'}
          className="text-sm font-medium text-brand hover:underline"
        >
          All →
        </Link>
      </div>
      <DateStrip selected={active} onSelect={(k) => setDay(k)} dates={dates} />
      <div className="mt-4 grid gap-2.5 xl:grid-cols-2">
        {loading
          ? Array.from({ length: 4 }, (_, i) => <EventRowSkeleton key={i} />)
          : list.map((e) => <EventCard key={e.id} event={e} variant="row" />)}
        {!loading && list.length === 0 && (
          <p className="col-span-full rounded-2xl bg-surface-2 p-6 text-center text-sm text-ink-dim">
            Nothing on.
          </p>
        )}
      </div>
    </section>
  )
}

/** Featured events sitting on a shelf (from the bookshelf reference). */
function Shelf({ events }: { events: Event[] }) {
  const reduced = useReducedMotion()
  if (!events.length) return null
  return (
    <section>
      <SectionHead
        title="Featured"
        action={
          <Link
            to="/events?sort=popular"
            className="text-sm font-medium text-brand hover:underline"
          >
            All →
          </Link>
        }
      />
      <div className="relative">
        <div className="no-scrollbar -mx-4 flex snap-x gap-5 overflow-x-auto px-4 pt-2 pb-0 sm:mx-0 sm:px-1">
          {events.map((e) => {
            const s = availability(e)
            return (
              <motion.div
                key={e.id}
                whileHover={reduced ? undefined : { y: -8, rotate: -0.6 }}
                transition={springSoft}
                className="w-[230px] shrink-0 snap-start sm:w-[250px]"
              >
                <Link to={`/events/${e.id}`} className="group block">
                  <div className="relative aspect-[3/4] overflow-hidden rounded-[18px] shadow-[0_22px_30px_-18px_rgb(0_0_0/0.45)]">
                    <Photo src={e.posterUrl} className="absolute inset-0" />
                    <div className="absolute inset-0 bg-[linear-gradient(to_top,rgb(0_0_0/0.75),transparent_50%)]" />
                    {s && (
                      <span className="absolute top-3 left-3 rounded-full bg-surface px-2.5 py-1 text-[11px] font-semibold text-brand">
                        {s.label}
                      </span>
                    )}
                    <div className="absolute inset-x-0 bottom-0 p-4 text-[#f4efe6]">
                      <p className="text-[11px] font-medium tracking-wide uppercase opacity-80">
                        {formatDate(e.startsAt)} · {formatTime(e.startsAt)}
                      </p>
                      <p className="mt-1 line-clamp-2 text-lg leading-tight font-semibold tracking-tight">
                        {e.title}
                      </p>
                    </div>
                  </div>
                </Link>
              </motion.div>
            )
          })}
        </div>
        {/* The shelf ledge the posters stand on. */}
        <div className="relative z-[-1] -mt-3 h-6 rounded-b-xl border border-t-0 border-line bg-surface shadow-2" />
      </div>
    </section>
  )
}

/** Category folders (from the folder reference): a pastel folder with photos tucked in. */
function Folders({ counts }: { counts: Record<string, number> }) {
  const navigate = useNavigate()
  const reduced = useReducedMotion()
  return (
    <section>
      <SectionHead title="Browse" />
      <Stagger className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-7">
        {CATEGORY_ORDER.map((key, i) => {
          const c = CATEGORY[key]
          return (
            <StaggerItem key={key} index={i}>
              <motion.button
                onClick={() => navigate(`/events?category=${key}`)}
                whileHover={reduced ? undefined : 'open'}
                className="group block w-full text-left"
              >
                <div className="relative h-36">
                  {/* Folder back with its tab. */}
                  <div
                    className="absolute inset-x-0 top-3 bottom-0 rounded-2xl"
                    style={{ background: c.tab, filter: 'brightness(0.93)' }}
                  />
                  <div
                    className="absolute top-0 left-0 h-6 w-16 rounded-t-xl"
                    style={{ background: c.tab, filter: 'brightness(0.93)' }}
                  />
                  {/* The photo tucked inside. */}
                  <motion.div
                    variants={{ open: { y: -14, rotate: -4 } }}
                    transition={springSoft}
                    className="absolute inset-x-4 top-5 h-24 overflow-hidden rounded-lg border-[3px] border-surface shadow-2"
                    style={{ rotate: i % 2 ? 3 : -2 }}
                  >
                    <Photo src={thumb(c.cover)} className="absolute inset-0" />
                  </motion.div>
                  {/* Folder front. */}
                  <div
                    className="absolute inset-x-0 bottom-0 flex h-[62%] items-end justify-between rounded-2xl p-3 shadow-[0_-1px_0_rgb(255_255_255/0.5)_inset]"
                    style={{ background: c.tab }}
                  >
                    <Icon name={c.icon} size={18} className="text-ink/70" />
                    <span className="mono text-[11px] text-ink/60">{counts[key] ?? 0}</span>
                  </div>
                </div>
                <p className="display mt-2 text-center text-xl">{c.label}</p>
              </motion.button>
            </StaggerItem>
          )
        })}
      </Stagger>
    </section>
  )
}

export function LandingPage() {
  useSmoothScroll()
  const all = useEvents({ sort: 'date', pageSize: 50 })
  const popular = useEvents({ sort: 'popular', pageSize: 8 })
  const events = useMemo(() => all.data?.items ?? [], [all.data])
  const featured = useMemo(() => events.filter((e) => e.featured), [events])
  const fortnight = useMemo(() => {
    const end = Date.now() + 14 * 86_400_000
    return events.filter((e) => new Date(e.startsAt).getTime() < end)
  }, [events])
  const counts = useMemo(
    () =>
      events.reduce<Record<string, number>>(
        (m, e) => ((m[e.category] = (m[e.category] ?? 0) + 1), m),
        {},
      ),
    [events],
  )

  return (
    <div className="space-y-14 pt-2 sm:space-y-16">
      <Hero events={featured.length ? featured : events} total={all.data?.total} />
      <Container className="space-y-14 sm:space-y-16">
        <ThisWeek events={fortnight} loading={all.isPending} />
        <Shelf events={featured} />
        <Folders counts={counts} />
        <section>
          <SectionHead
            title="Selling fast"
            action={
              <Link
                to="/events?sort=popular"
                className="text-sm font-medium text-brand hover:underline"
              >
                All →
              </Link>
            }
          />
          {popular.isError ? (
            <ErrorState
              body={(popular.error as Error).message}
              action={<Button onClick={() => popular.refetch()}>Retry</Button>}
            />
          ) : (
            <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {popular.isPending
                ? Array.from({ length: 8 }, (_, i) => <EventCardSkeleton key={i} />)
                : popular.data.items.map((e, i) => (
                    <StaggerItem key={e.id} index={i}>
                      <EventCard event={e} />
                    </StaggerItem>
                  ))}
            </Stagger>
          )}
        </section>
      </Container>
    </div>
  )
}
