import { cn } from '@/lib/cn'

import { TIERS, type TierKey } from './tiers'

/** The tier color system in one chip: glowing dot + name (+ optional price). */
export function TierChip({
  tier,
  label,
  price,
  className,
}: {
  tier: TierKey
  label?: string
  price?: string
  className?: string
}) {
  const t = TIERS[tier]
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center gap-2 rounded-full border px-2.5 text-xs font-medium',
        className,
      )}
      style={{
        color: t.color,
        borderColor: `color-mix(in oklab, ${t.color} 35%, transparent)`,
        background: `color-mix(in oklab, ${t.color} 10%, transparent)`,
      }}
    >
      <span
        className="size-2 rounded-full"
        style={{ background: t.color, boxShadow: `0 0 10px ${t.color}` }}
      />
      <span className="text-ink">{label ?? t.label}</span>
      {price && <span className="mono text-ink-dim">{price}</span>}
    </span>
  )
}
