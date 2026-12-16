// Tier legend with prices and live availability. Clicking a tier highlights its zones.

import { TIER_ORDER, type TierKey } from '@/components/tiers'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import type { VenueLayout, ZoneCount } from '../types'

export function Legend({
  layout,
  zoneCounts,
  priceOf,
  tierName,
  highlight,
  onHighlight,
}: {
  layout: VenueLayout
  zoneCounts: Record<string, ZoneCount>
  priceOf: (tier: TierKey) => number | undefined
  tierName: (tier: TierKey) => string
  highlight: TierKey | null
  onHighlight: (tier: TierKey | null) => void
}) {
  const tiers = TIER_ORDER.filter((t) => layout.zones.some((z) => z.tier === t))
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">Prices</h2>
        {highlight && (
          <button
            type="button"
            onClick={() => onHighlight(null)}
            className="text-xs text-ink-dim underline-offset-2 hover:text-ink hover:underline"
          >
            Show all
          </button>
        )}
      </div>
      <ul className="space-y-1">
        {tiers.map((t) => {
          const zones = layout.zones.filter((z) => z.tier === t)
          const left = zones.reduce((n, z) => n + (zoneCounts[z.id]?.left ?? z.capacity), 0)
          const cap = zones.reduce((n, z) => n + z.capacity, 0)
          const price = priceOf(t)
          const on = highlight === t
          const color = `var(--tier-${t})`
          return (
            <li key={t}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onHighlight(on ? null : t)}
                className={cn(
                  'group flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors',
                  on ? 'border-transparent bg-surface-2' : 'border-transparent hover:bg-surface-2',
                  highlight && !on && 'opacity-55',
                )}
                style={on ? { borderColor: `color-mix(in oklab, ${color} 45%, transparent)` } : {}}
              >
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ background: color, boxShadow: `0 0 10px ${color}` }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{tierName(t)}</span>
                  <span className="mono block text-[11px] text-ink-dim">
                    {left > 0
                      ? `${left.toLocaleString()} of ${cap.toLocaleString()} left`
                      : 'Sold out'}
                  </span>
                </span>
                {price !== undefined && (
                  <span className="mono text-sm font-semibold tabular">{formatPrice(price)}</span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 pt-2 text-[11px] text-ink-dim">
        <LegendKey label="Available" swatch="bg-tier-standard" />
        <LegendKey label="Yours" swatch="bg-mine ring-2 ring-brand" />
        <LegendKey
          label="Held"
          swatch="bg-ink/30 bg-[repeating-linear-gradient(45deg,transparent_0_2px,var(--ink-dim)_2px_3px)]"
        />
        <LegendKey label="Sold" swatch="bg-line" />
        <LegendKey label="♿ Accessible" />
      </ul>
    </div>
  )
}

function LegendKey({ label, swatch }: { label: string; swatch?: string }) {
  return (
    <li className="flex items-center gap-1.5">
      {swatch && <span className={cn('size-2.5 rounded-full', swatch)} />}
      {label}
    </li>
  )
}
