import type { HTMLMotionProps } from 'motion/react'
import { forwardRef, type ReactNode } from 'react'
import { PressableButton } from '@/motion/primitives'
import { cn } from '@/lib/cn'

import { sizes, variants, type Size, type Variant } from './buttonStyles'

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
