import { cn } from '@/lib/cn'

export type Variant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger'
export type Size = 'sm' | 'md' | 'lg' | 'icon'

export const variants: Record<Variant, string> = {
  primary: 'bg-brand text-brand-ink shadow-1 hover:brightness-[1.06] active:brightness-95',
  secondary: 'bg-deep text-deep-ink hover:opacity-90',
  ghost: 'text-ink-dim hover:text-ink hover:bg-surface-2',
  outline: 'border border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-2',
  danger: 'bg-err text-white hover:brightness-110',
}

export const sizes: Record<Size, string> = {
  sm: 'h-8 px-3.5 text-[13px] gap-1.5 rounded-full',
  md: 'h-10 px-5 text-sm gap-2 rounded-full',
  lg: 'h-12 px-7 text-[15px] gap-2 rounded-full',
  icon: 'h-10 w-10 rounded-full',
}

const base =
  'relative inline-flex select-none items-center justify-center font-medium whitespace-nowrap transition-[background-color,color,border-color,filter,opacity,transform] duration-150 active:scale-[0.98]'

/** Button styles for things that aren't <Button>, like router links. */
export const buttonClass = (variant: Variant = 'primary', size: Size = 'md', className?: string) =>
  cn(base, variants[variant], sizes[size], className)
