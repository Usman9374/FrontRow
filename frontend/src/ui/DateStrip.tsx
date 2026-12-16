import { motion } from 'motion/react'
import { cn } from '@/lib/cn'
import { springSoft } from '@/motion/tokens'
import { useDateStrip } from './headless'

/** Day pills (cinema references): weekday under the date, the chosen day filled red. */
export function DateStrip({
  selected,
  onSelect,
  dates,
  days = 14,
  className,
}: {
  selected: string | null
  onSelect: (key: string | null) => void
  dates?: string[]
  days?: number
  className?: string
}) {
  const strip = useDateStrip({ days, selected, onSelect, dates })
  return (
    <div
      {...strip.groupProps}
      className={cn('no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-1', className)}
    >
      {strip.days.map((d) => {
        const on = d.key === selected
        return (
          <button
            key={d.key}
            {...strip.dayProps(d)}
            tabIndex={on || (!selected && d.isToday) ? 0 : -1}
            className={cn(
              'relative flex h-[72px] w-[58px] shrink-0 flex-col items-center justify-center rounded-2xl border text-center transition-colors',
              on
                ? 'border-transparent text-brand-ink'
                : 'border-line bg-surface text-ink hover:border-line-strong',
              d.count === 0 && !on && 'text-ink-faint',
            )}
          >
            {on && (
              <motion.span
                layoutId="date-pill"
                transition={springSoft}
                className="absolute inset-0 rounded-2xl bg-brand shadow-2"
              />
            )}
            <span
              className={cn(
                'relative mb-1 size-1 rounded-full',
                d.count ? (on ? 'bg-brand-ink' : 'bg-brand') : 'bg-transparent',
              )}
            />
            <span className="relative text-lg leading-none font-semibold tabular">
              {d.date.getDate()}
            </span>
            <span
              className={cn('relative mt-1 text-[11px]', on ? 'text-brand-ink/85' : 'text-ink-dim')}
            >
              {d.isToday ? 'Today' : d.date.toLocaleDateString('en-PK', { weekday: 'short' })}
            </span>
          </button>
        )
      })}
    </div>
  )
}
