import { TIERS } from '@/components/tiers'
import { cn } from '@/lib/cn'
import type { VenueLayout } from './types'

/**
 * A static, lightweight picture of a layout: zone outlines in tier colours over the
 * pitch or stage. Used where the full konva map would be too heavy (forms, lists).
 */
export function VenuePreview({ layout, className }: { layout: VenueLayout; className?: string }) {
  const pad = Math.max(layout.bounds.w, layout.bounds.h) * 0.03
  return (
    <svg
      viewBox={`${-pad} ${-pad} ${layout.bounds.w + pad * 2} ${layout.bounds.h + pad * 2}`}
      className={cn('h-full w-full', className)}
      role="img"
      aria-label={`${layout.name} layout preview`}
    >
      {layout.assets
        .filter((a) => a.kind !== 'label' && a.path)
        .map((a) => (
          <path
            key={a.id}
            d={a.path}
            fill={
              a.kind === 'pitch' || a.kind === 'field'
                ? 'color-mix(in oklab, var(--ok) 22%, transparent)'
                : 'var(--surface-2)'
            }
            stroke="var(--line)"
            strokeWidth={1.5}
          />
        ))}
      {layout.zones.map((z) => (
        <path
          key={z.id}
          d={z.path}
          fill={TIERS[z.tier].color}
          fillOpacity={z.standing ? 0.35 : 0.7}
          stroke={TIERS[z.tier].color}
          strokeWidth={1}
        >
          <title>{`${z.name} · ${z.capacity.toLocaleString('en-PK')}`}</title>
        </path>
      ))}
    </svg>
  )
}
