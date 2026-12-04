import * as RTabs from '@radix-ui/react-tabs'
import { motion } from 'motion/react'
import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { springSoft } from '@/motion/tokens'

export interface TabItem {
  value: string
  label: ReactNode
  /** Leave out to use the tabs as a segmented switch. */
  content?: ReactNode
}

/** Tabs whose active pill slides between triggers (shared layout). */
export function Tabs({
  items,
  value,
  onValueChange,
  className,
}: {
  items: TabItem[]
  value: string
  onValueChange: (v: string) => void
  className?: string
}) {
  const layoutId = useId()
  return (
    <RTabs.Root value={value} onValueChange={onValueChange} className={className}>
      <RTabs.List className="inline-flex rounded-xl border border-line bg-surface p-1">
        {items.map((it) => (
          <RTabs.Trigger
            key={it.value}
            value={it.value}
            className={cn(
              'relative h-8 rounded-lg px-3.5 text-sm font-medium transition-colors',
              value === it.value ? 'text-ink' : 'text-ink-dim hover:text-ink',
            )}
          >
            {value === it.value && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-lg bg-surface-2 shadow-1"
                transition={springSoft}
              />
            )}
            <span className="relative">{it.label}</span>
          </RTabs.Trigger>
        ))}
      </RTabs.List>
      {items
        .filter((it) => it.content !== undefined)
        .map((it) => (
          <RTabs.Content key={it.value} value={it.value} className="mt-4 outline-none">
            {it.content}
          </RTabs.Content>
        ))}
    </RTabs.Root>
  )
}
