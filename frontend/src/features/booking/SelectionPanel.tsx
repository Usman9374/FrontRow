// The running selection beside the map: seats and standing tickets, a total that counts
// up, and the way on to checkout (phase 4).

import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/Button'
import { Icon } from '@/components/Icon'
import type { TierKey } from '@/components/tiers'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import { dur, springPop } from '@/motion/tokens'
import { CountUp } from '@/motion/primitives'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { MAX_PER_ORDER } from './rules'
import { selectionCount, useSelection } from './selection'

export function SelectionPanel({
  priceOf,
  className,
}: {
  priceOf: (tier: TierKey) => number | undefined
  className?: string
}) {
  const { seats, standing, removeSeat, setStanding, clear } = useSelection()
  const reduced = useReducedMotion()
  const count = selectionCount({ seats, standing })
  const total =
    seats.reduce((n, s) => n + (priceOf(s.tier) ?? 0), 0) +
    standing.reduce((n, s) => n + (priceOf(s.tier) ?? 0) * s.qty, 0)

  const item = {
    initial: reduced ? { opacity: 0 } : { opacity: 0, x: 24, scale: 0.96 },
    animate: { opacity: 1, x: 0, scale: 1 },
    exit: reduced ? { opacity: 0 } : { opacity: 0, x: -16, height: 0, marginTop: 0 },
    transition: reduced ? { duration: dur.base } : springPop,
  }

  return (
    <section
      aria-label="Your selection"
      className={cn('rounded-[var(--radius-card)] border border-line bg-surface p-4', className)}
    >
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">
          Your selection{' '}
          <span className="mono font-normal text-ink-dim">
            {count}/{MAX_PER_ORDER}
          </span>
        </h2>
        {count > 0 && (
          <button
            type="button"
            onClick={clear}
            className="text-xs text-ink-dim underline-offset-2 hover:text-ink hover:underline"
          >
            Clear
          </button>
        )}
      </div>

      {count === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-5 text-center text-sm text-ink-dim">
          Zoom into a stand and pick your seats.
        </p>
      ) : (
        <ul className="mt-3 space-y-1.5">
          <AnimatePresence initial={false}>
            {seats.map((s) => (
              <motion.li key={s.id} layout={!reduced} {...item} className="overflow-hidden">
                <Line
                  tier={s.tier}
                  title={s.label}
                  sub={`Row ${s.row} · ${s.zoneName}`}
                  price={priceOf(s.tier)}
                  onRemove={() => removeSeat(s.id)}
                />
              </motion.li>
            ))}
            {standing.map((s) => (
              <motion.li key={s.zoneId} layout={!reduced} {...item} className="overflow-hidden">
                <Line
                  tier={s.tier}
                  title={`${s.qty} × Standing`}
                  sub={s.zoneName}
                  price={(priceOf(s.tier) ?? 0) * s.qty}
                  onRemove={() => setStanding(s, 0)}
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <div className="mt-4 flex items-end justify-between border-t border-line pt-4">
        <span className="text-sm text-ink-dim">Total</span>
        <span className="mono text-2xl font-semibold">
          Rs <CountUp value={Math.round(total / 100)} duration={0.5} running />
        </span>
      </div>
      <Button
        size="lg"
        className="mt-3 w-full"
        disabled
        title="Holding seats and checkout arrive in phase 4"
      >
        Continue to checkout <Icon name="arrow" size={18} />
      </Button>
      <p className="mt-2 text-center text-[11px] text-ink-dim">
        {count > 0 ? 'Seats are not held until checkout.' : 'Up to 6 tickets per order.'}
      </p>
    </section>
  )
}

function Line({
  tier,
  title,
  sub,
  price,
  onRemove,
}: {
  tier: TierKey
  title: string
  sub: string
  price?: number
  onRemove: () => void
}) {
  const color = `var(--tier-${tier})`
  return (
    <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2">
      <span
        className="h-8 w-1 shrink-0 rounded-full"
        style={{ background: color, boxShadow: `0 0 10px ${color}` }}
      />
      <span className="min-w-0 flex-1">
        <span className="mono block text-sm font-semibold">{title}</span>
        <span className="block truncate text-xs text-ink-dim">{sub}</span>
      </span>
      {price !== undefined && <span className="mono text-sm">{formatPrice(price)}</span>}
      <button
        type="button"
        aria-label={`Remove ${title}`}
        onClick={onRemove}
        className="grid size-7 place-items-center rounded-lg text-ink-dim transition-colors hover:bg-surface hover:text-ink"
      >
        <Icon name="x" size={15} />
      </button>
    </div>
  )
}

export function GroupSizePicker() {
  const groupSize = useSelection((s) => s.groupSize)
  const setGroupSize = useSelection((s) => s.setGroupSize)
  return (
    <div>
      <h2 className="text-sm font-semibold" id="group-size">
        Seats together
      </h2>
      <div
        role="radiogroup"
        aria-labelledby="group-size"
        className="mt-2 grid grid-cols-6 gap-1 rounded-xl bg-surface-2 p-1"
      >
        {Array.from({ length: MAX_PER_ORDER }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={groupSize === n}
            onClick={() => setGroupSize(n)}
            className={cn(
              'relative h-9 rounded-lg text-sm font-semibold transition-colors',
              groupSize === n ? 'text-brand-ink' : 'text-ink-dim hover:text-ink',
            )}
          >
            {groupSize === n && (
              <motion.span
                layoutId="group-size-pill"
                className="absolute inset-0 rounded-lg bg-brand"
                transition={springPop}
              />
            )}
            <span className="mono relative">{n}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
