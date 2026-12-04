import type { HTMLMotionProps } from 'motion/react'
import { forwardRef, type ReactNode } from 'react'
import { PressableButton } from '@/motion/primitives'
import { cn } from '@/lib/cn'

type Variant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger'
type Size = 'sm' | 'md' | 'lg' | 'icon'

const variants: Record<Variant, string> = {
  primary:
    'bg-brand text-brand-ink shadow-[0_8px_24px_-8px_var(--brand-glow)] hover:brightness-110',
  secondary: 'bg-surface-2 text-ink hover:bg-[color-mix(in_oklab,var(--surface-2),var(--ink)_6%)]',
  ghost: 'text-ink-dim hover:text-ink hover:bg-surface-2',
  outline: 'border border-line text-ink hover:border-ink-dim hover:bg-surface-2',
  danger: 'bg-err text-white hover:brightness-110',
}

const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-sm gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-6 text-base gap-2 rounded-2xl',
  icon: 'h-10 w-10 rounded-xl',
}

export interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: Variant
  size?: Size
  loading?: boolean
  children?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading,
    disabled,
    className,
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  return (
    <PressableButton
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'relative inline-flex select-none items-center justify-center font-medium whitespace-nowrap',
        'transition-[background-color,color,border-color,filter,opacity] duration-150',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading && (
        <span
          aria-hidden
          className="absolute inset-0 m-auto size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
        />
      )}
      <span className={cn('inline-flex items-center gap-[inherit]', loading && 'invisible')}>
        {children}
      </span>
    </PressableButton>
  )
})
