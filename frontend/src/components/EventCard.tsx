import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { cn } from '@/lib/cn'
import type { Category, Event } from '@/api/schemas'
import { CATEGORY, thumbOf } from './categories'
import { formatPrice, formatTime } from '@/lib/format'
import { springSoft } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { Photo } from '@/ui/Photo'
import { Skeleton } from './Badge'
import { Icon } from './Icon'

/**
 * The event's photo (or uploaded poster). Without one, a quiet tinted fill in the event's
 * hue. `layoutId` makes the card's photo grow into the event page header (shared layout).
 */
export function Poster({
  hue,
  category,
  layoutId,
  className,
  image,
  compact,
  large,
}: {
  hue: number
  category: Category
  layoutId?: string
  className?: string
  image?: string | null
  /** Thumbnail: no category chip, small file. */
  compact?: boolean
  /** Use the full-size photo (headers, heroes). */
  large?: boolean
}) {
  const src = large ? image : thumbOf(image)
  return (
    <motion.div
      layoutId={layoutId}
      className={cn('relative h-full w-full overflow-hidden', className)}
      style={{
        background: `linear-gradient(150deg, hsl(${hue} 35% 88%), hsl(${(hue + 30) % 360} 30% 78%))`,
      }}
    >
      {image ? (
        <Photo src={src} className="absolute inset-0 bg-transparent" eager={large} />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-ink/30">
          <Icon name={CATEGORY[category].icon} size={compact ? 20 : 40} strokeWidth={1.4} />
        </div>
      )}
      {!compact && (
        <span className="absolute bottom-3 left-3 inline-flex h-7 items-center gap-1.5 rounded-full bg-surface px-2.5 text-xs font-medium text-ink shadow-1">
          <Icon name={CATEGORY[category].icon} size={13} />
          {CATEGORY[category].label}
        </span>
      )}
    </motion.div>
  )
}

const dayParts = (iso: string) => {
  const d = new Date(iso)
  return {
    weekday: d.toLocaleDateString('en-PK', { weekday: 'short' }),
    day: d.getDate(),
    month: d.toLocaleDateString('en-PK', { month: 'short' }),
  }
}

/** Short, honest availability line: replaces a progress bar with words. */
export function availability(e: Pick<Event, 'seatsLeft' | 'capacity' | 'priceFrom'>) {
  const left = e.seatsLeft / e.capacity
  if (e.seatsLeft === 0) return { label: 'Sold out', tone: 'err' as const }
  if (left < 0.12) return { label: 'Almost gone', tone: 'warn' as const }
  if (left < 0.3) return { label: 'Selling fast', tone: 'warn' as const }
  if (e.priceFrom === 0) return { label: 'Free entry', tone: 'ok' as const }
  return null
}

const toneClass = {
  err: 'bg-err/10 text-err',
  warn: 'bg-brand-soft text-brand',
  ok: 'bg-ok/10 text-ok',
}

export function EventCard({
  event,
  variant = 'grid',
  action,
}: {
  event: Event
  variant?: 'grid' | 'row'
  /** Overlaid in the photo corner, outside the link (e.g. the favourite heart). */
  action?: ReactNode
}) {
  const reduced = useReducedMotion()
  const d = dayParts(event.startsAt)
  const status = availability(event)
  const price = event.priceFrom === 0 ? 'Free' : `from ${formatPrice(event.priceFrom)}`

  if (variant === 'row') {
    // Date-first listing row (Resident Advisor / DICE style).
    return (
      <motion.article
        whileHover={reduced ? undefined : { y: -2 }}
        transition={springSoft}
        className="group relative rounded-[var(--radius-card)] border border-line bg-surface shadow-1 transition-shadow hover:shadow-2"
      >
        <Link
          to={`/events/${event.id}`}
          className="flex items-center gap-4 rounded-[inherit] p-2.5 pr-4 outline-none focus-visible:ring-2 focus-visible:ring-brand sm:gap-5"
        >
          <div className="flex w-12 shrink-0 flex-col items-center text-center sm:w-14">
            <span className="text-[11px] font-medium text-brand uppercase">{d.weekday}</span>
            <span className="text-2xl leading-none font-semibold tabular">{d.day}</span>
            <span className="text-[11px] text-ink-dim uppercase">{d.month}</span>
          </div>
          <div className="aspect-[4/3] w-24 shrink-0 overflow-hidden rounded-xl sm:w-36">
            <Poster
              hue={event.posterHue}
              image={event.posterUrl}
              category={event.category}
              compact
              layoutId={reduced ? undefined : `poster-${event.id}`}
              className="transition-transform duration-500 group-hover:scale-[1.04]"
            />
          </div>
          <div className={cn('min-w-0 flex-1', action && 'pr-10')}>
            <p className="mb-0.5 text-xs text-ink-dim">
              {CATEGORY[event.category].label} · {formatTime(event.startsAt)}
            </p>
            <h3 className="truncate text-base font-semibold tracking-tight sm:text-lg">
              {event.title}
            </h3>
            <p className="truncate text-sm text-ink-dim">
              {event.venueName}, {event.city}
            </p>
          </div>
          <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
            <span className="mono text-sm font-semibold">{price}</span>
            {status && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[11px] font-medium',
                  toneClass[status.tone],
                )}
              >
                {status.label}
              </span>
            )}
          </div>
        </Link>
        {action && (
          <div className="absolute top-1/2 right-3 -translate-y-1/2 sm:hidden">{action}</div>
        )}
      </motion.article>
    )
  }

  return (
    <motion.article
      whileHover={reduced ? undefined : { y: -4 }}
      transition={springSoft}
      className="group relative h-full rounded-[var(--radius-card)] border border-line bg-surface p-2 shadow-1 transition-shadow hover:shadow-2"
    >
      <Link
        to={`/events/${event.id}`}
        className="flex h-full flex-col rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <div className="relative aspect-[4/3] overflow-hidden rounded-[14px]">
          <Poster
            hue={event.posterHue}
            image={event.posterUrl}
            category={event.category}
            layoutId={reduced ? undefined : `poster-${event.id}`}
            className="transition-transform duration-700 ease-[var(--ease-out)] group-hover:scale-[1.05]"
          />
          <span className="absolute top-2.5 left-2.5 flex flex-col items-center rounded-xl bg-surface px-2.5 py-1.5 text-center shadow-1">
            <span className="text-[10px] font-semibold text-brand uppercase">{d.month}</span>
            <span className="text-lg leading-none font-semibold tabular">{d.day}</span>
          </span>
        </div>
        <div className="flex flex-1 flex-col px-2 pt-3 pb-1.5">
          <p className="mb-1 text-xs text-ink-dim">
            {d.weekday} · {formatTime(event.startsAt)} · {event.city}
          </p>
          <h3 className="line-clamp-2 text-[17px] leading-snug font-semibold tracking-tight text-balance">
            {event.title}
          </h3>
          <p className="mt-0.5 truncate text-sm text-ink-dim">{event.venueName}</p>
          <div className="mt-auto flex items-center justify-between gap-2 pt-3">
            <span className="mono text-sm font-semibold">{price}</span>
            {status && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[11px] font-medium',
                  toneClass[status.tone],
                )}
              >
                {status.label}
              </span>
            )}
          </div>
        </div>
      </Link>
      {action && <div className="absolute top-4 right-4">{action}</div>}
    </motion.article>
  )
}

export function EventCardSkeleton() {
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-surface p-2">
      <Skeleton className="aspect-[4/3] rounded-[14px]" />
      <div className="space-y-2.5 px-2 pt-3 pb-2">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-5 w-4/5" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-20" />
      </div>
    </div>
  )
}

export function EventRowSkeleton() {
  return (
    <div className="flex items-center gap-5 rounded-[var(--radius-card)] border border-line bg-surface p-2.5">
      <Skeleton className="h-12 w-12" />
      <Skeleton className="aspect-[4/3] w-24 rounded-xl sm:w-36" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-5 w-3/5" />
        <Skeleton className="h-4 w-2/5" />
      </div>
    </div>
  )
}
