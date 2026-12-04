import { useSession } from '@/features/auth/session'
import { AnimatePresence, motion } from 'motion/react'
import { lazy, Suspense, useState } from 'react'
import { useNavigate } from 'react-router'
import { useEvents } from '@/api/events'
import { useEventLayout } from '@/api/venues'
import { Button } from '@/components/Button'
import { CATEGORY } from '@/components/categories'
import { EventCard, EventCardSkeleton } from '@/components/EventCard'
import { Icon } from '@/components/Icon'
import { Container } from '@/components/PageHeader'
import { ErrorState } from '@/components/States'
import { TierChip } from '@/components/TierChip'
import { TIER_ORDER } from '@/components/tiers'
import { CountUp, Reveal, Stagger, StaggerItem } from '@/motion/primitives'
import { dur, ease } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { useCan3D } from '@/features/venue/three/canUse3D'
import { useSmoothScroll } from '@/lib/useSmoothScroll'

const Venue3D = lazy(() => import('@/features/venue/three/Venue3D'))

/** 2D hero art: stadium rings that light up. Shown while 3D loads, or when 3D is off. */
function HeroRings() {
  const reduced = useReducedMotion()
  const rings = [
    { rx: 300, ry: 120, color: 'var(--tier-general)' },
    { rx: 240, ry: 96, color: 'var(--tier-standard)' },
    { rx: 185, ry: 74, color: 'var(--tier-enclosure)' },
    { rx: 135, ry: 54, color: 'var(--tier-premium)' },
    { rx: 92, ry: 37, color: 'var(--tier-vip)' },
  ]
  return (
    <svg viewBox="0 0 640 300" className="w-full" aria-hidden>
      <defs>
        <radialGradient id="pitch" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--ok)" stopOpacity="0.5" />
          <stop offset="100%" stopColor="var(--ok)" stopOpacity="0.08" />
        </radialGradient>
      </defs>
      {rings.map((r, i) => (
        <motion.ellipse
          key={i}
          cx="320"
          cy="160"
          rx={r.rx}
          ry={r.ry}
          fill="none"
          stroke={r.color}
          strokeWidth="9"
          strokeDasharray="3 5"
          initial={{ opacity: 0, pathLength: reduced ? 1 : 0 }}
          animate={{ opacity: 0.85, pathLength: 1 }}
          transition={{
            duration: reduced ? dur.base : 1.4,
            delay: reduced ? 0 : 0.15 + i * 0.12,
            ease: ease.inOut,
          }}
          style={{ filter: `drop-shadow(0 0 8px ${r.color})` }}
        />
      ))}
      <ellipse cx="320" cy="160" rx="55" ry="22" fill="url(#pitch)" />
      <rect x="314" y="150" width="12" height="20" rx="2" fill="var(--ink)" opacity="0.4" />
      {[60, 580].map((x, i) => (
        <motion.g
          key={x}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: reduced ? 0 : 1.2 + i * 0.25, duration: dur.slow }}
        >
          <line x1={x} y1="40" x2={x} y2="140" stroke="var(--line)" strokeWidth="3" />
          <circle
            cx={x}
            cy="36"
            r="9"
            fill="var(--ink)"
            style={{ filter: 'drop-shadow(0 0 18px var(--ink))' }}
          />
        </motion.g>
      ))}
    </svg>
  )
}

/** The 3D stadium at dusk, slowly turning; floodlights flicker on, brighter as you scroll. */
function HeroStadium() {
  const can3D = useCan3D()
  const cricket = useEvents({ category: 'cricket', pageSize: 1 })
  const layout = useEventLayout(can3D ? cricket.data?.items[0]?.id : undefined)
  const [ready, setReady] = useState(false)
  return (
    <div className="relative aspect-[5/4] w-full">
      <AnimatePresence>
        {!ready && (
          <motion.div
            key="rings"
            className="absolute inset-0 grid place-items-center"
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: dur.slow }}
          >
            <HeroRings />
          </motion.div>
        )}
      </AnimatePresence>
      {can3D && layout.data && (
        <Suspense fallback={null}>
          <motion.div
            className="absolute inset-0 [mask-image:radial-gradient(closest-side,black_72%,transparent)]"
            initial={{ opacity: 0 }}
            animate={{ opacity: ready ? 1 : 0 }}
            transition={{ duration: dur.epic, ease: ease.out }}
          >
            <Venue3D
              mode="hero"
              layout={layout.data}
              className="h-full w-full"
              onReady={() => setReady(true)}
            />
          </motion.div>
        </Suspense>
      )}
    </div>
  )
}

const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false'

export function LandingPage() {
  useSmoothScroll()
  const navigate = useNavigate()
  const featured = useEvents({ sort: 'popular', pageSize: 6 })
  const signedIn = useSession((s) => !!s.user)
  const eventCount = featured.data?.total
  const biggest = Math.max(26196, ...(featured.data?.items.map((e) => e.capacity) ?? []))

  return (
    <>
      <section className="relative overflow-hidden">
        <Container className="grid items-center gap-10 pt-14 pb-16 lg:grid-cols-[1.05fr_1fr] lg:pt-24">
          <div>
            <Reveal>
              <p className="mono mb-5 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs text-ink-dim">
                <span className="size-1.5 animate-pulse rounded-full bg-ok" /> Live seat maps
                {eventCount ? ` for ${eventCount} events` : ''}
              </p>
            </Reveal>
            <Reveal delay={0.05}>
              <h1 className="text-[clamp(3rem,8vw,6rem)] leading-[0.92] font-bold">
                Pick your <span className="text-brand">exact</span> seat.
              </h1>
            </Reveal>
            <Reveal delay={0.12}>
              <p className="mt-6 max-w-lg text-lg text-ink-dim text-balance">
                Cricket stadiums, concert arenas, theatres and open grounds. See the view, hold it
                for ten minutes, and walk in with a QR ticket.
              </p>
            </Reveal>
            <Reveal delay={0.18} className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" onClick={() => navigate('/events')}>
                Find an event <Icon name="arrow" size={18} />
              </Button>
              {!signedIn && (
                <Button size="lg" variant="outline" onClick={() => navigate('/login')}>
                  {USE_MOCKS ? 'Try a demo account' : 'Sign in'}
                </Button>
              )}
            </Reveal>
            <Reveal delay={0.24} className="mt-10 grid max-w-md grid-cols-3 gap-6">
              {[
                { n: biggest, label: 'seats in one stadium' },
                { n: 5, label: 'venue types' },
                { n: 0, label: 'double bookings' },
              ].map((s) => (
                <div key={s.label}>
                  <p className="mono text-2xl font-semibold">
                    <CountUp value={s.n} />
                  </p>
                  <p className="mt-1 text-xs text-ink-dim">{s.label}</p>
                </div>
              ))}
            </Reveal>
          </div>
          <Reveal delay={0.1} y={30} className="relative">
            <div className="absolute inset-0 -z-10 rounded-full bg-[radial-gradient(closest-side,var(--brand-glow),transparent)] blur-2xl" />
            <HeroStadium />
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {TIER_ORDER.map((t) => (
                <TierChip key={t} tier={t} />
              ))}
            </div>
          </Reveal>
        </Container>
      </section>

      <Container>
        <Reveal className="mb-6 flex items-end justify-between">
          <div>
            <p className="mono mb-2 text-xs tracking-[0.2em] text-brand uppercase">Featured</p>
            <h2 className="text-3xl font-bold sm:text-4xl">Selling fastest</h2>
          </div>
          <Button variant="ghost" onClick={() => navigate('/events')}>
            See all <Icon name="arrow" size={16} />
          </Button>
        </Reveal>

        {featured.isError ? (
          <ErrorState
            body={(featured.error as Error).message}
            action={<Button onClick={() => featured.refetch()}>Retry</Button>}
          />
        ) : (
          <Stagger className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {featured.isPending
              ? Array.from({ length: 6 }, (_, i) => <EventCardSkeleton key={i} />)
              : featured.data.items.map((e, i) => (
                  <StaggerItem key={e.id} index={i}>
                    <EventCard event={e} />
                  </StaggerItem>
                ))}
          </Stagger>
        )}

        <Reveal className="mt-20">
          <h2 className="text-3xl font-bold sm:text-4xl">Browse by category</h2>
        </Reveal>
        <Stagger className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {Object.entries(CATEGORY).map(([key, c], i) => (
            <StaggerItem key={key} index={i}>
              <button
                onClick={() => navigate(`/events?category=${key}`)}
                className="flex w-full flex-col items-start gap-6 rounded-2xl border border-line bg-surface p-4 text-left transition-colors hover:border-brand/50 hover:bg-surface-2"
              >
                <Icon name={c.icon} size={22} className="text-brand" />
                <span className="font-medium">{c.label}</span>
              </button>
            </StaggerItem>
          ))}
        </Stagger>

        <Reveal className="mt-20">
          <h2 className="text-3xl font-bold sm:text-4xl">How it works</h2>
        </Reveal>
        <Stagger className="mt-6 grid gap-5 md:grid-cols-3">
          {[
            {
              icon: 'stadium',
              title: 'Pick on the map',
              body: 'Zoom into any stand and choose seats side by side. No orphan seats left behind.',
            },
            {
              icon: 'lock',
              title: 'Held for 10 minutes',
              body: 'Your seats are locked while you pay. Retrying is safe: you are never charged twice.',
            },
            {
              icon: 'ticket',
              title: 'QR at the gate',
              body: 'Your ticket lives in your wallet. Staff scan it once, and it is yours.',
            },
          ].map((s, i) => (
            <StaggerItem key={s.title} index={i}>
              <div className="h-full rounded-[var(--radius-card)] border border-line bg-surface p-6">
                <div className="flex items-center justify-between">
                  <Icon name={s.icon as 'stadium'} size={26} className="text-brand" />
                  <span className="mono text-sm text-ink-dim">0{i + 1}</span>
                </div>
                <h3 className="mt-8 text-xl font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm text-ink-dim">{s.body}</p>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </Container>
    </>
  )
}
