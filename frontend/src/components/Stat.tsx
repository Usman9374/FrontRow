import { Icon, type IconName } from '@/components/Icon'
import { cn } from '@/lib/cn'
import { CountUp } from '@/motion/primitives'

/** A dashboard stat box: label, counted-up value and the change against the previous period. */
export function Stat({
  label,
  value,
  icon,
  format,
  changePct,
  changeUnit = '%',
  hint,
}: {
  label: string
  value: number
  icon: IconName
  format?: (n: number) => string
  /** null = no previous period to compare with. */
  changePct?: number | null
  changeUnit?: string
  hint?: string
}) {
  const up = (changePct ?? 0) > 0
  const down = (changePct ?? 0) < 0
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-1">
      <div className="flex items-center justify-between text-ink-dim">
        <span className="text-sm">{label}</span>
        <Icon name={icon} size={18} />
      </div>
      <p className="mt-3 truncate text-2xl font-semibold tracking-tight tabular xl:text-[28px]">
        <CountUp value={value} format={format} />
      </p>
      {changePct !== undefined && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-dim">
          {changePct === null ? (
            <span>No earlier period</span>
          ) : (
            <>
              <span
                className={cn(
                  'mono inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium',
                  up && 'bg-ok/12 text-ok',
                  down && 'bg-err/12 text-err',
                  !up && !down && 'bg-surface-2',
                )}
              >
                {(up || down) && <Icon name={up ? 'trend-up' : 'trend-down'} size={12} />}
                {up ? '+' : ''}
                {changePct.toLocaleString('en-PK', { maximumFractionDigits: 1 })}
                {changeUnit}
              </span>
              <span>{hint ?? 'vs previous period'}</span>
            </>
          )}
        </p>
      )}
    </div>
  )
}
