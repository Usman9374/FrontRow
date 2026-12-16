import * as RSelect from '@radix-ui/react-select'
import { useId } from 'react'
import { cn } from '@/lib/cn'
import { Label } from './Input'
import { Icon } from './Icon'

export interface SelectOption {
  value: string
  label: string
}

export function Select({
  label,
  value,
  onValueChange,
  options,
  placeholder = 'Select…',
  className,
  'aria-label': ariaLabel,
}: {
  label?: string
  /** Name for screen readers when there's no visible label. */
  'aria-label'?: string
  value?: string
  onValueChange: (v: string) => void
  options: SelectOption[]
  placeholder?: string
  className?: string
}) {
  const id = useId()
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && <Label htmlFor={id}>{label}</Label>}
      <RSelect.Root value={value} onValueChange={onValueChange}>
        <RSelect.Trigger
          id={id}
          aria-label={label ? undefined : ariaLabel}
          className="inline-flex h-11 items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3.5 text-[15px] text-ink outline-none transition-colors hover:border-line-strong focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/40 data-[placeholder]:text-ink-dim"
        >
          <RSelect.Value placeholder={placeholder} />
          <RSelect.Icon className="text-ink-dim">
            <Icon name="chevron-down" size={16} />
          </RSelect.Icon>
        </RSelect.Trigger>
        <RSelect.Portal>
          <RSelect.Content
            position="popper"
            sideOffset={6}
            className="z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-2xl border border-line bg-surface shadow-3 data-[state=open]:animate-[pop-in_160ms_var(--ease-out)]"
          >
            <RSelect.Viewport className="p-1">
              {options.map((o) => (
                <RSelect.Item
                  key={o.value}
                  value={o.value}
                  className="relative flex h-9 cursor-pointer select-none items-center rounded-xl pr-8 pl-3 text-sm text-ink outline-none data-[highlighted]:bg-surface-2"
                >
                  <RSelect.ItemText>{o.label}</RSelect.ItemText>
                  <RSelect.ItemIndicator className="absolute right-2 text-brand">
                    <Icon name="check" size={16} />
                  </RSelect.ItemIndicator>
                </RSelect.Item>
              ))}
            </RSelect.Viewport>
          </RSelect.Content>
        </RSelect.Portal>
      </RSelect.Root>
    </div>
  )
}
