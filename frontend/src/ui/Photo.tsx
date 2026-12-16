import { cn } from '@/lib/cn'
import { useImageStatus } from './headless'

/**
 * An event photo: shimmer while loading, then a blur-in. If the file fails, a quiet warm
 * fill takes its place (never a broken-image icon).
 */
export function Photo({
  src,
  alt = '',
  className,
  imgClassName,
  position = 'center',
  eager,
}: {
  src: string | null | undefined
  alt?: string
  className?: string
  imgClassName?: string
  /** CSS object-position, for photos whose subject is off-centre. */
  position?: string
  eager?: boolean
}) {
  const { status, imgProps } = useImageStatus(src)
  return (
    <div
      className={cn(
        'overflow-hidden bg-surface-2',
        !/\b(absolute|fixed|sticky)\b/.test(className ?? '') && 'relative',
        className,
      )}
    >
      {status === 'loading' && <div className="skeleton absolute inset-0" aria-hidden />}
      {status === 'error' && (
        <div
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(135deg,var(--surface-2),var(--surface-3))]"
        />
      )}
      {src && status !== 'error' && (
        <img
          {...imgProps}
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          style={{ objectPosition: position }}
          className={cn(
            'absolute inset-0 h-full w-full object-cover',
            status === 'loaded' ? 'photo-in' : 'opacity-0',
            imgClassName,
          )}
        />
      )}
    </div>
  )
}
