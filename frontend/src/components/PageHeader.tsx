import type { ReactNode } from 'react'
import { Reveal } from '@/motion/primitives'

export function PageHeader({
  eyebrow,
  title,
  actions,
}: {
  eyebrow?: ReactNode
  title: ReactNode
  /** Ignored: headers are title-only now (kept so callers still compile). */
  body?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 pt-6 pb-6 sm:flex-row sm:items-end sm:justify-between">
      <Reveal>
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="display text-[clamp(2.4rem,5vw,3.6rem)]">{title}</h1>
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
