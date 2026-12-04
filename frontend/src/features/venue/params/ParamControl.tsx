import { cn } from '@/lib/cn'
import type { ParamField } from './fields'

export function ParamControl({
  field,
  value,
  onChange,
  format,
}: {
  field: ParamField
  value: unknown
  onChange: (v: unknown) => void
  format?: (v: number) => string
}) {
  const id = `ctl-${field.key}`
  if (field.type === 'toggle')
    return (
      <label htmlFor={id} className="flex cursor-pointer items-center justify-between text-sm">
        {field.label}
        <input
          id={id}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className="size-4 accent-[var(--brand)]"
        />
      </label>
    )
  if (field.type === 'choice')
    return (
      <div className="space-y-1.5">
        <span className="text-sm">{field.label}</span>
        <div className="flex gap-1 rounded-xl bg-surface-2 p-1">
          {field.options.map((o) => {
            const on = String(value) === o
            return (
              <button
                key={o}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(typeof value === 'number' ? Number(o) : o)}
                className={cn(
                  'h-8 flex-1 rounded-lg text-sm capitalize transition-colors',
                  on ? 'bg-surface text-ink shadow-1' : 'text-ink-dim hover:text-ink',
                )}
              >
                {o}
              </button>
            )
          })}
        </div>
      </div>
    )
  const n = Number(value)
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="flex items-baseline justify-between text-sm">
        {field.label}
        <span className="mono text-xs text-ink-dim">{format ? format(n) : n}</span>
      </label>
      <input
        id={id}
        type="range"
        min={field.min}
        max={field.max}
        step={field.step ?? 1}
        value={n}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--brand)]"
      />
    </div>
  )
}
