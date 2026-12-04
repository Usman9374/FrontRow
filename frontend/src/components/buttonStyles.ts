import { cn } from '@/lib/cn'

export type Variant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger'
export type Size = 'sm' | 'md' | 'lg' | 'icon'

export const variants: Record<Variant, string> = {
  primary:
    'bg-brand text-brand-ink shadow-[0_8px_24px_-8px_var(--brand-glow)] hover:brightness-110',
  secondary: 'bg-surface-2 text-ink hover:bg-[color-mix(in_oklab,var(--surface-2),var(--ink)_6%)]',
  ghost: 'text-ink-dim hover:text-ink hover:bg-surface-2',
  outline: 'border border-line text-ink hover:border-ink-dim hover:bg-surface-2',
  danger: 'bg-err text-white hover:brightness-110',
}

export const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-sm gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-6 text-base gap-2 rounded-2xl',
  icon: 'h-10 w-10 rounded-xl',
}


const base =
  'relative inline-flex select-none items-center justify-center font-medium whitespace-nowrap transition-[background-color,color,border-color,filter,opacity] duration-150'

/** Button styles for things that aren't <Button>, like router links. */
export const buttonClass = (variant: Variant = 'primary', size: Size = 'md', className?: string) =>
  cn(base, variants[variant], sizes[size], className)
