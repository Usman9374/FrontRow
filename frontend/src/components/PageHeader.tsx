import type { ReactNode } from 'react'
import { Reveal } from '@/motion/primitives'

export function PageHeader({
  eyebrow,
  title,
  body,
  actions,
}: {
  eyebrow?: ReactNode
  title: ReactNode
  body?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-6 pt-10 pb-8 sm:flex-row sm:items-end sm:justify-between">
      <Reveal>
        {eyebrow && (
          <p className="mono mb-3 text-xs tracking-[0.2em] text-brand uppercase">{eyebrow}</p>
        )}
        <h1 className="text-4xl font-bold sm:text-5xl">{title}</h1>
        {body && <p className="mt-3 max-w-xl text-ink-dim">{body}</p>}
      </Reveal>
      {actions && <Reveal delay={0.08}>{actions}</Reveal>}
    </div>
  )
}

const WIDTH = {
  '3xl': 'max-w-3xl',
  '5xl': 'max-w-5xl',
  '6xl': 'max-w-6xl',
  '7xl': 'max-w-7xl',
} as const

/** Page width wrapper. Pass `size` for a narrower page (a max-w class in className would lose to max-w-7xl). */
export const Container = ({
  children,
  className = '',
  size = '7xl',
}: {
  children: ReactNode
  className?: string
  size?: keyof typeof WIDTH
}) => <div className={`mx-auto w-full ${WIDTH[size]} px-4 sm:px-6 ${className}`}>{children}</div>
