// Standing (GA) zones are sold by quantity: a stepper and a live capacity bar.

import { useState } from 'react'
import { Button } from '@/components/Button'
import { Dialog } from '@/components/Dialog'
import { TierChip } from '@/components/TierChip'
import type { TierKey } from '@/components/tiers'
import type { Zone, ZoneCount } from '@/features/venue/types'
import { formatPrice } from '@/lib/format'
import { MAX_PER_ORDER } from './rules'

export function StandingDialog({
  zone,
  count,
  price,
  tierName,
  current,
  room,
  blocked,
  onClose,
  onConfirm,
}: {
  zone: Zone | null
  count?: ZoneCount
  price?: number
  tierName: (t: TierKey) => string
  /** Already in the selection for this zone. */
  current: number
  /** Tickets still allowed, not counting this zone's current quantity. */
  room: number
  blocked?: string | null
  onClose: () => void
  onConfirm: (qty: number) => void
}) {
  // The parent keys this dialog by zone, so the stepper starts fresh for each zone.
  const [picked, setQty] = useState(current || 1)

  if (!zone) return <Dialog open={false} onOpenChange={onClose} title="" />
  const cap = count?.capacity ?? zone.capacity
  const left = count?.left ?? cap
  const max = Math.max(0, Math.min(left + current, room + current, MAX_PER_ORDER))
  // Places can sell out while the dialog is open: never offer more than are left.
  const qty = Math.max(1, Math.min(picked, max))
  const soldPct = cap ? ((cap - left) / cap) * 100 : 0
  const color = `var(--tier-${zone.tier})`

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={zone.name}
      description="Standing area. No assigned seats: come early for the best spot."
      footer={
        <>
          {current > 0 && (
            <Button variant="ghost" onClick={() => onConfirm(0)}>
              Remove
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!!blocked || max === 0} onClick={() => onConfirm(qty)}>
            {current ? 'Update' : 'Add'} {qty} ticket{qty === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="flex items-center justify-between">
        <TierChip tier={zone.tier} label={tierName(zone.tier)} />
        {price !== undefined && (
          <span className="mono font-semibold">{formatPrice(price)} each</span>
        )}
      </div>

      <div className="mt-5">
        <div className="flex items-baseline justify-between text-xs text-ink-dim">
          <span>Capacity</span>
          <span className="mono">
            {left.toLocaleString()} of {cap.toLocaleString()} left
          </span>
        </div>
        <div
          className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(soldPct)}
          aria-label="Share already sold"
        >
          <div
            className="h-full rounded-full transition-[width] duration-500"
            style={{ width: `${soldPct}%`, background: color, boxShadow: `0 0 12px ${color}` }}
          />
        </div>
      </div>

      <div className="mt-6 flex items-center justify-center gap-5">
        <Button
          variant="outline"
          size="icon"
          aria-label="One fewer"
          disabled={qty <= 1}
          onClick={() => setQty(Math.max(1, qty - 1))}
        >
          <span className="text-xl leading-none">−</span>
        </Button>
        <output className="mono w-16 text-center text-4xl font-semibold tabular" aria-live="polite">
          {qty}
        </output>
        <Button
          variant="outline"
          size="icon"
          aria-label="One more"
          disabled={qty >= max}
          onClick={() => setQty(Math.min(max, qty + 1))}
        >
          <span className="text-xl leading-none">+</span>
        </Button>
      </div>
      <p className="mt-3 text-center text-xs text-ink-dim">
        {blocked
          ? blocked
          : max === 0
            ? left === 0
              ? 'This area is sold out.'
              : `Your order is full (max ${MAX_PER_ORDER} tickets).`
            : `Up to ${max} here${max < MAX_PER_ORDER ? '' : ` (max ${MAX_PER_ORDER} per order)`}.`}
        {price !== undefined && max > 0 && !blocked && (
          <>
            {' '}
            Total <span className="mono text-ink">{formatPrice(price * qty)}</span>
          </>
        )}
      </p>
    </Dialog>
  )
}
