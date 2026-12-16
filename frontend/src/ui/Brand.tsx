import { cn } from '@/lib/cn'

/** Width / height of the cut-out wordmark (public/brand/frontrow-*.png). */
const RATIO = 4197 / 823

/**
 * The frontrow wordmark. Drawn as a CSS mask over `currentColor`, so one image follows the
 * text color and both themes. Size it with a height class (h-6, h-10…).
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="frontrow"
      className={cn('inline-block h-6 shrink-0 bg-current align-middle', className)}
      style={{
        aspectRatio: RATIO,
        WebkitMask: 'url(/brand/frontrow-dark.png) center / contain no-repeat',
        mask: 'url(/brand/frontrow-dark.png) center / contain no-repeat',
      }}
    />
  )
}

/** The two-star sparkle from the logo, as a vector. Inherits the text color. */
export function Sparkle({ className }: { className?: string }) {
  return (
    <svg viewBox="12 10 40 34" className={cn('size-5', className)} aria-hidden fill="currentColor">
      <path d="M28 12c1 9.6 6.4 15 16 16-9.6 1-15 6.4-16 16-1-9.6-6.4-15-16-16 9.6-1 15-6.4 16-16Z" />
      <path d="M46 10c.4 3.6 2.4 5.6 6 6-3.6.4-5.6 2.4-6 6-.4-3.6-2.4-5.6-6-6 3.6-.4 5.6-2.4 6-6Z" />
    </svg>
  )
}

/** The square app mark: sparkle on midnight (same as the favicon). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-[10px] bg-deep text-deep-ink',
        className,
      )}
    >
      <Sparkle className="size-[62%]" />
    </span>
  )
}

/** The halftone texture from the logo artwork, for dark brand panels. */
export const HALFTONE = '/brand/halftone.jpg'
