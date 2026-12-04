import type { ReactNode } from 'react'
import { Reveal } from '@/motion/primitives'
import { cn } from '@/lib/cn'
import { Icon, type IconName } from './Icon'

export function EmptyState({
  icon = 'sparkle',
  title,
  body,
  action,
  className,
}: {
  icon?: IconName
  title: ReactNode
  body?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <Reveal
      className={cn(
        'flex flex-col items-center rounded-[var(--radius-card)] border border-dashed border-line px-6 py-14 text-center',
        className,
      )}
    >
      <div className="grid size-14 place-items-center rounded-2xl bg-surface-2 text-ink-dim">
        <Icon name={icon} size={26} />
      </div>
      <h3 className="mt-5 text-xl font-semibold">{title}</h3>
      {body && <p className="mt-2 max-w-sm text-sm text-ink-dim text-balance">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </Reveal>
  )
}

export function ErrorState({
  title = 'Something went wrong',
  body,
  action,
  className,
}: {
  title?: ReactNode
  body?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <Reveal
      role="alert"
      className={cn(
        'flex flex-col items-center rounded-[var(--radius-card)] border border-err/30 bg-err/5 px-6 py-14 text-center',
        className,
      )}
    >
      <div className="grid size-14 place-items-center rounded-2xl bg-err/12 text-err">
        <Icon name="alert" size={26} />
      </div>
      <h3 className="mt-5 text-xl font-semibold">{title}</h3>
      {body && <p className="mt-2 max-w-sm text-sm text-ink-dim text-balance">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </Reveal>
  )
}
