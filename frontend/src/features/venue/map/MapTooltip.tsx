import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** A small glass card that follows the pointer over the canvas. */
export function MapTooltip({
  x,
  y,
  bounds,
  tone = 'default',
  children,
}: {
  x: number
  y: number
  bounds: { w: number; h: number }
  tone?: 'default' | 'error'
  children: ReactNode
}) {
  // Flip to the other side of the pointer near the right/bottom edges.
  const left = x > bounds.w - 260 ? x - 16 : x + 16
  const top = y > bounds.h - 140 ? y - 16 : y + 16
  return (
    <div
      role="tooltip"
      className={cn(
        'pointer-events-none absolute z-20 max-w-[250px] rounded-xl border bg-glass px-3 py-2 text-sm shadow-2 backdrop-blur-md',
        tone === 'error' ? 'border-err/50' : 'border-line',
      )}
      style={{
        left,
        top,
        transform: `translate(${x > bounds.w - 260 ? '-100%' : '0'}, ${y > bounds.h - 140 ? '-100%' : '0'})`,
      }}
    >
      {children}
    </div>
  )
}
