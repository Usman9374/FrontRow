// The running selection beside the map: seats and standing tickets, a total that counts
// up, and the way on to checkout: POST /holds, then /checkout/:holdId.

import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { bookingApi } from '@/api/booking'
import { ApiError } from '@/api/client'
import { Button } from '@/components/Button'
import { Icon } from '@/components/Icon'
import { toast } from '@/components/toasts'
import type { TierKey } from '@/components/tiers'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import { dur, springPop } from '@/motion/tokens'
import { CountUp } from '@/motion/primitives'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { MAX_PER_ORDER } from './rules'
import { basketKey, selectionCount, useSelection } from './selection'

/** Count and total of the current selection. */
function useBasket(priceOf: (tier: TierKey) => number | undefined) {
  const seats = useSelection((s) => s.seats)
  const standing = useSelection((s) => s.standing)
  const count = selectionCount({ seats, standing })
  const total =
    seats.reduce((n, s) => n + (priceOf(s.tier) ?? 0), 0) +
    standing.reduce((n, s) => n + (priceOf(s.tier) ?? 0) * s.qty, 0)
  return { count, total }
}

/** Hold the seats for 10 minutes (POST /holds), reusing a live hold when the basket hasn't changed. */
function useToCheckout() {
  const navigate = useNavigate()
  const [holding, setHolding] = useState(false)
  const toCheckout = async () => {
    const s = useSelection.getState()
    const key = basketKey(s)
    setHolding(true)
    try {
      // Reuse the hold only while the server still has it ACTIVE (it may have run out).
      if (s.hold && s.hold.key === key) {
        const live = await bookingApi.getHold(s.hold.holdId).catch(() => null)
        if (live?.status === 'ACTIVE') {
          navigate(`/checkout/${live.holdId}`)
          return
        }
        s.setHold(null)
      }
      s.releaseHold()
      const hold = await bookingApi.hold({
        eventId: s.eventId!,
        seatIds: s.seats.map((x) => x.id),
        standing: s.standing.map((x) => ({ zoneId: x.zoneId, qty: x.qty })),
        requestId: crypto.randomUUID(),
      })
      s.setHold({
        holdId: hold.holdId,
        eventId: hold.eventId,
        key,
        seatIds: s.seats.map((x) => x.id),
      })
      navigate(`/checkout/${hold.holdId}`)
    } catch (e) {
      const err = e as ApiError
      toast.err(
        err.code === 'SEAT_TAKEN'
          ? 'Too slow, someone beat you to it'
          : 'Could not hold your seats',
        err.message,
      )
    } finally {
      setHolding(false)
    }
  }
  return { holding, toCheckout }
}

export function SelectionPanel({
  priceOf,
  className,
  blocked,
}: {
  priceOf: (tier: TierKey) => number | undefined
  className?: string
  /** Why this user can't check out (signed out, wrong role). */
  blocked?: string | null
}) {
  const { seats, standing, removeSeat, setStanding, clear } = useSelection()
  const reduced = useReducedMotion()
  const { count, total } = useBasket(priceOf)
  const { holding, toCheckout } = useToCheckout()

  const item = {
    initial: reduced ? { opacity: 0 } : { opacity: 0, x: 24, scale: 0.96 },
    animate: { opacity: 1, x: 0, scale: 1 },
    exit: reduced ? { opacity: 0 } : { opacity: 0, x: -16, height: 0, marginTop: 0 },
    transition: reduced ? { duration: dur.base } : springPop,
  }

  return (
    <section
      data-cart-target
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
        disabled={count === 0 || !!blocked}
        loading={holding}
        onClick={toCheckout}
      >
        Continue to checkout <Icon name="arrow" size={18} />
      </Button>
      <p className="mt-2 text-center text-[11px] text-ink-dim">
        {count > 0
          ? 'We hold your seats for 10 minutes while you pay.'
          : 'Up to 6 tickets per order.'}
      </p>
    </section>
  )
}

/**
 * Phones and tablets: the selection panel sits below the map, out of reach while you pick.
 * This bar keeps the count, total and Continue on screen, above the bottom tab bar.
 */
export function MobileSelectionBar({
  priceOf,
  blocked,
}: {
  priceOf: (tier: TierKey) => number | undefined
  blocked?: string | null
}) {
  const reduced = useReducedMotion()
  const { count, total } = useBasket(priceOf)
  const { holding, toCheckout } = useToCheckout()
  // Portaled: inside the page transition's transform, "fixed" would follow the page.
  return createPortal(
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          className="bg-surface fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 border-t border-line/70 md:bottom-0 lg:hidden"
          initial={reduced ? { opacity: 0 } : { y: '100%' }}
          animate={reduced ? { opacity: 1 } : { y: 0 }}
          exit={reduced ? { opacity: 0 } : { y: '100%' }}
          transition={reduced ? { duration: dur.base } : springPop}
        >
          <div data-cart-target className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-ink-dim">
                {count} ticket{count === 1 ? '' : 's'} selected
              </p>
              <p className="mono text-lg leading-tight font-semibold">
                Rs <CountUp value={Math.round(total / 100)} duration={0.5} running />
              </p>
            </div>
            <Button disabled={!!blocked} loading={holding} onClick={toCheckout}>
              Continue <Icon name="arrow" size={16} />
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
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
