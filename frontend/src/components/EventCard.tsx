import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { cn } from '@/lib/cn'
import type { Category, Event } from '@/api/schemas'
import { CATEGORY } from './categories'
import { formatDate, formatPrice, formatTime } from '@/lib/format'
import { springSoft } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { Badge, Skeleton } from './Badge'
import { Icon } from './Icon'
import { TIERS } from './tiers'

/**
 * Generated poster art: a floodlit gradient + concentric "stands" in the event's hue.
 * `layoutId` makes the card's poster grow into the event page header (shared layout).
 */
export function Poster({
  hue,
  category,
  layoutId,
  className,
  image,
  compact,
}: {
  hue: number
  category: Category
  layoutId?: string
  className?: string
  /** An uploaded poster; drawn over the generated one. */
  image?: string | null
  /** Thumbnail: no category chip. */
  compact?: boolean
}) {
  return (
    <motion.div
      layoutId={layoutId}
      className={cn('relative h-full w-full overflow-hidden', className)}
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
      {image && <img src={image} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      {!compact && (
        <div className="absolute top-3 left-3">
          <span className="glass inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-ink">
            <Icon name={CATEGORY[category].icon} size={14} />
            {CATEGORY[category].label}
          </span>
        </div>
      )}
    </motion.div>
  )
}

export function EventCard({
  event,
  variant = 'grid',
  action,
}: {
  event: Event
  variant?: 'grid' | 'row'
  /** Overlaid in the poster corner, outside the link (e.g. the favourite heart). */
  action?: ReactNode
}) {
  const reduced = useReducedMotion()
  const left = event.seatsLeft / event.capacity
  const sellingFast = left < 0.2
  const row = variant === 'row'
  const bar = (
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
  )
  const tierDots = (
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
  )
  return (
    <motion.article
      whileHover={reduced ? undefined : { y: row ? -2 : -4 }}
      transition={springSoft}
      className="group relative h-full overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-1 transition-shadow hover:shadow-2"
    >
      <Link
        to={`/events/${event.id}`}
        className={cn(
          'flex h-full rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset',
          row ? 'flex-row' : 'flex-col',
        )}
      >
        <div className={row ? 'w-36 shrink-0 sm:w-56' : 'aspect-[16/10]'}>
          <Poster
            hue={event.posterHue}
            image={event.posterUrl}
            category={event.category}
            layoutId={reduced ? undefined : `poster-${event.id}`}
          />
        </div>
        <div className={cn('flex flex-1 flex-col gap-3 p-4', row && 'min-w-0 sm:p-5')}>
          <div
            className={cn('flex items-center gap-2 text-xs text-ink-dim', row && action && 'pr-11')}
          >
            <span className="mono">{formatDate(event.startsAt)}</span>
            <span>·</span>
            <span className="mono">{formatTime(event.startsAt)}</span>
            {sellingFast && (
              <Badge tone="warn" dot className="ml-auto">
                Selling fast
              </Badge>
            )}
          </div>
          <div className="min-w-0">
            <h3
              className={cn(
                'font-display leading-tight font-semibold text-balance',
                row ? 'text-lg sm:text-xl' : 'text-lg',
              )}
            >
              {event.title}
            </h3>
            <p className="mt-1 flex items-center gap-1 truncate text-sm text-ink-dim">
              <Icon name="pin" size={14} />
              {event.venueName}, {event.city}
            </p>
            {row && (
              <p className="mt-1 truncate text-sm text-ink-dim max-sm:hidden">{event.subtitle}</p>
            )}
          </div>
          <div className="mt-auto flex items-end justify-between gap-3 pt-2">
            <div>
              <p className="text-xs text-ink-dim">from</p>
              <p className="mono text-base font-semibold">{formatPrice(event.priceFrom)}</p>
            </div>
            {tierDots}
          </div>
          {bar}
        </div>
      </Link>
      {action && (
        <div className={cn('absolute top-2.5', row ? 'right-2.5' : 'right-2.5')}>{action}</div>
      )}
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

export function EventRowSkeleton() {
  return (
    <div className="flex overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
      <Skeleton className="h-40 w-36 shrink-0 rounded-none sm:w-56" />
      <div className="flex-1 space-y-3 p-5">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-5 w-3/5" />
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-6 w-20" />
      </div>
    </div>
  )
}
