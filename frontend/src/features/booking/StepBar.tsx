import { motion } from 'motion/react'
import { Fragment } from 'react'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/cn'
import { springSoft } from '@/motion/tokens'

export const STEPS = ['Select', 'Hold', 'Pay', 'Ready'] as const

/** Select → Hold → Pay → Ready. `current` is the step in progress (0-based). */
export function StepBar({ current, className }: { current: number; className?: string }) {
  return (
    <ol className={cn('flex items-center gap-2', className)} aria-label="Checkout progress">
      {STEPS.map((label, i) => {
        const done = i < current || current === STEPS.length - 1
        const active = i === current
        return (
          <Fragment key={label}>
            {i > 0 && (
              <li
                aria-hidden
                className="relative h-px flex-1 overflow-hidden bg-line-strong"
              >
                <motion.span
                  className="absolute inset-y-0 left-0 bg-deep"
                  initial={false}
                  animate={{ width: i <= current ? '100%' : '0%' }}
                  transition={springSoft}
                />
              </li>
            )}
            <li
              aria-current={active ? 'step' : undefined}
              className="flex items-center gap-2 text-sm"
            >
              <span
                className={cn(
                  'grid size-6 place-items-center rounded-full border text-[11px] font-semibold transition-colors duration-300',
                  done
                    ? 'border-deep bg-deep text-deep-ink'
                    : active
                      ? 'border-brand bg-brand text-brand-ink shadow-[0_0_0_4px_var(--brand-glow)]'
                      : 'border-line text-ink-dim',
                )}
              >
                {done ? <Icon name="check" size={14} /> : <span className="mono">{i + 1}</span>}
              </span>
              <span className={cn('text-[13px] font-medium max-sm:hidden', active || done ? 'text-ink' : 'text-ink-dim')}>
                {label}
              </span>
            </li>
          </Fragment>
        )
      })}
    </ol>
  )
}
