import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** A report card: what the chart is, one line on what it shows, and the SQL behind it. */
export function ChartCard({
  eyebrow,
  title,
  shows,
  sql,
  actions,
  children,
  className,
}: {
  eyebrow?: string
  title: string
  shows?: ReactNode
  sql?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col rounded-[var(--radius-card)] border border-line bg-surface p-5',
        className,
      )}
    >
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {eyebrow && (
            <p className="mono mb-1 text-[11px] tracking-[0.18em] text-brand uppercase">
              {eyebrow}
            </p>
          )}
          <h2 className="text-lg font-semibold">{title}</h2>
          {shows && <p className="mt-1 max-w-prose text-sm text-ink-dim">{shows}</p>}
        </div>
        {actions}
      </header>
      <div className="min-h-0 flex-1">{children}</div>
      {sql && (
        <details className="group mt-4 border-t border-line pt-3">
          <summary className="cursor-pointer list-none text-xs text-ink-dim select-none hover:text-ink">
            <span className="inline-block transition-transform group-open:rotate-90">›</span> The
            Oracle query
          </summary>
          <pre className="mono mt-2 overflow-x-auto rounded-xl bg-surface-2 p-3 text-[11px] leading-relaxed text-ink-dim">
            {sql}
          </pre>
        </details>
      )}
    </section>
  )
}
