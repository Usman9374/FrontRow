import { motion } from 'motion/react'
import { Link } from 'react-router'
import type { Category, Event } from '@/api/schemas'
import { CATEGORY } from './categories'
import { formatDate, formatPrice, formatTime } from '@/lib/format'
import { springSoft } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { Badge, Skeleton } from './Badge'
import { Icon } from './Icon'
import { TIERS } from './tiers'

/** Generated poster art: a floodlit gradient + concentric "stands" in the event's hue. */
function Poster({ hue, category }: { hue: number; category: Category }) {
  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{
        background: `radial-gradient(120% 90% at 20% 0%, hsl(${hue} 90% 62% / .9), transparent 55%),
                     radial-gradient(90% 80% at 100% 100%, hsl(${(hue + 60) % 360} 85% 50% / .75), transparent 60%),
                     linear-gradient(160deg, hsl(${hue} 45% 18%), hsl(${(hue + 30) % 360} 40% 8%))`,
      }}
    >
      <svg
        viewBox="0 0 200 120"
        className="absolute -bottom-8 left-1/2 w-[130%] -translate-x-1/2 opacity-40"
        aria-hidden
      >
        {[0, 1, 2, 3].map((i) => (
          <ellipse
            key={i}
            cx="100"
            cy="120"
            rx={30 + i * 22}
            ry={14 + i * 11}
            fill="none"
            stroke="white"
            strokeWidth="1.2"
            strokeDasharray="2 3"
          />
        ))}
      </svg>
      <div className="absolute top-3 left-3">
        <span className="glass inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-ink">
          <Icon name={CATEGORY[category].icon} size={14} />
          {CATEGORY[category].label}
        </span>
      </div>
    </div>
  )
}

export function EventCard({ event }: { event: Event }) {
  const reduced = useReducedMotion()
  const left = event.seatsLeft / event.capacity
  const sellingFast = left < 0.2
  return (
    <motion.article
      whileHover={reduced ? undefined : { y: -4 }}
      transition={springSoft}
      className="group h-full overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-1 transition-shadow hover:shadow-2"
    >
      <Link to={`/events/${event.id}`} className="flex h-full flex-col outline-none">
        <div className="aspect-[16/10]">
          <Poster hue={event.posterHue} category={event.category} />
        </div>
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div className="flex items-center gap-2 text-xs text-ink-dim">
            <span className="mono">{formatDate(event.startsAt)}</span>
            <span>·</span>
            <span className="mono">{formatTime(event.startsAt)}</span>
            {sellingFast && (
              <Badge tone="warn" dot className="ml-auto">
                Selling fast
              </Badge>
            )}
          </div>
          <div>
            <h3 className="font-display text-lg leading-tight font-semibold text-balance">
              {event.title}
            </h3>
            <p className="mt-1 flex items-center gap-1 text-sm text-ink-dim">
              <Icon name="pin" size={14} />
              {event.venueName}, {event.city}
            </p>
          </div>
          <div className="mt-auto flex items-end justify-between gap-3 pt-2">
            <div>
              <p className="text-xs text-ink-dim">from</p>
              <p className="mono text-base font-semibold">{formatPrice(event.priceFrom)}</p>
            </div>
            <div className="flex -space-x-1" aria-label="Ticket tiers">
              {event.tiers.map((t) => (
                <span
                  key={t.tierKey}
                  title={t.name}
                  className="size-3.5 rounded-full ring-2 ring-surface"
                  style={{ background: TIERS[t.tierKey].color }}
                />
              ))}
            </div>
          </div>
          <div
            className="h-1 overflow-hidden rounded-full bg-surface-2"
            aria-label={`${Math.round(left * 100)}% of seats left`}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${(1 - left) * 100}%`,
                background: sellingFast ? 'var(--warn)' : 'var(--brand)',
              }}
            />
          </div>
        </div>
      </Link>
    </motion.article>
  )
}

export function EventCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
      <Skeleton className="aspect-[16/10] rounded-none" />
      <div className="space-y-3 p-4">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-5 w-4/5" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-6 w-20" />
      </div>
    </div>
  )
}
