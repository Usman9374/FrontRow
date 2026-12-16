import { motion } from 'motion/react'
import { useId } from 'react'
import { cn } from '@/lib/cn'
import { springSoft } from '@/motion/tokens'
import { useSegmented, type SegmentedOption } from './headless'

/** iOS-style segmented control: a solid white thumb slides over a quiet track. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
  size = 'md',
}: {
  options: SegmentedOption<T>[]
  value: T
  onChange: (v: T) => void
  label: string
  className?: string
  size?: 'sm' | 'md'
}) {
  const s = useSegmented({ options, value, onChange, label })
  const layoutId = useId()
  return (
    <div {...s.groupProps} className={cn('inline-flex rounded-full bg-surface-2 p-1', className)}>
      {s.items.map((it) => (
        <button
          key={it.value}
          {...it.props}
          className={cn(
            'relative rounded-full font-medium transition-colors',
            size === 'sm' ? 'h-7 px-3 text-xs' : 'h-8 px-4 text-sm',
            it.selected ? 'text-ink' : 'text-ink-dim hover:text-ink',
          )}
        >
          {it.selected && (
            <motion.span
              layoutId={layoutId}
              transition={springSoft}
              className="absolute inset-0 rounded-full bg-surface shadow-1"
            />
          )}
          <span className="relative">{it.label}</span>
        </button>
      ))}
    </div>
  )
}
