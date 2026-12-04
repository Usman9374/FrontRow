import type { ReactNode } from 'react'
import { Skeleton } from '@/components/Badge'
import { EmptyState } from '@/components/States'
import type { IconName } from '@/components/Icon'
import { cn } from '@/lib/cn'

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  className?: string
  /** Hide on small screens (the row turns into a card there instead). */
  hideOnMobile?: boolean
  align?: 'left' | 'right'
}

/**
 * A plain table with a sticky header. On phones each row becomes a stacked card, so
 * nothing scrolls sideways.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  loading,
  empty,
  className,
}: {
  rows: T[] | undefined
  columns: Column<T>[]
  rowKey: (row: T) => string | number
  loading?: boolean
  empty?: { icon?: IconName; title: string; body?: string }
  className?: string
}) {
  if (loading && !rows)
    return (
      <div className={cn('space-y-2', className)}>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    )
  if (rows && rows.length === 0 && empty)
    return (
      <EmptyState className={className} icon={empty.icon} title={empty.title} body={empty.body} />
    )

  return (
    <div
      className={cn(
        'overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface',
        className,
      )}
    >
      <table className="hidden w-full text-sm lg:table">
        <thead className="sticky top-0 z-10 bg-surface-2/95 backdrop-blur">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn(
                  'px-4 py-3 text-left text-xs font-medium tracking-wide text-ink-dim uppercase',
                  c.align === 'right' && 'text-right',
                  c.className,
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={cn('divide-y divide-line', loading && 'opacity-60 transition-opacity')}>
          {rows?.map((r) => (
            <tr key={rowKey(r)} className="transition-colors hover:bg-surface-2/60">
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={cn(
                    'px-4 py-3 align-middle',
                    c.align === 'right' && 'text-right whitespace-nowrap',
                    c.className,
                  )}
                >
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <ul className={cn('divide-y divide-line lg:hidden', loading && 'opacity-60')}>
        {rows?.map((r) => (
          <li key={rowKey(r)} className="space-y-1.5 p-4 text-sm">
            {columns
              .filter((c) => !c.hideOnMobile)
              .map((c) => (
                <div key={c.key} className="flex items-start justify-between gap-4">
                  <span className="shrink-0 text-xs text-ink-dim">{c.header}</span>
                  <span className="min-w-0 text-right break-words">{c.cell(r)}</span>
                </div>
              ))}
          </li>
        ))}
      </ul>
    </div>
  )
}
