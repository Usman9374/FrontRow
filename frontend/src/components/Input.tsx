import { AnimatePresence, motion } from 'motion/react'
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { dur, ease } from '@/motion/tokens'

export function FieldError({ id, message }: { id?: string; message?: string }) {
  return (
    <AnimatePresence initial={false}>
      {message && (
        <motion.p
          id={id}
          role="alert"
          initial={{ opacity: 0, height: 0, y: -4 }}
          animate={{ opacity: 1, height: 'auto', y: 0 }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: dur.base, ease: ease.out }}
          className="text-sm text-err"
        >
          {message}
        </motion.p>
      )}
    </AnimatePresence>
  )
}

export function Label({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
      {children}
    </label>
  )
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  hint?: string
  leading?: ReactNode
  trailing?: ReactNode
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, leading, trailing, className, id, ...rest },
  ref,
) {
  const autoId = useId()
  const inputId = id ?? autoId
  const errId = `${inputId}-error`
  return (
    <div className="flex flex-col gap-1.5">
      {label && <Label htmlFor={inputId}>{label}</Label>}
      <div
        className={cn(
          'group flex h-11 items-center gap-2 rounded-2xl border bg-surface px-3.5 transition-colors',
          'focus-within:border-brand focus-within:shadow-[0_0_0_4px_var(--brand-glow)]',
          error ? 'border-err' : 'border-line hover:border-line-strong',
        )}
      >
        {leading && <span className="text-ink-dim">{leading}</span>}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          className={cn(
            'h-full w-full min-w-0 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-dim/70',
            className,
          )}
          {...rest}
        />
        {trailing}
      </div>
      {hint && !error && <p className="text-xs text-ink-dim">{hint}</p>}
      <FieldError id={errId} message={error} />
    </div>
  )
})
