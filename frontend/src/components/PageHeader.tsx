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

export const Container = ({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) => <div className={`mx-auto w-full max-w-7xl px-4 sm:px-6 ${className}`}>{children}</div>
