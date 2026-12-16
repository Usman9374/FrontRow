import { Slot } from '@radix-ui/react-slot'
import type { ComponentPropsWithoutRef } from 'react'
import { cn } from '@/lib/cn'

/** A solid floating pill (the navigation "bubbles"). `asChild` to make a link or nav one. */
export function Bubble({
  asChild,
  className,
  ...props
}: ComponentPropsWithoutRef<'div'> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'div'
  return (
    <Comp
      className={cn(
        'bubble flex items-center rounded-full transition-[padding,height,box-shadow] duration-300',
        className,
      )}
      {...props}
    />
  )
}

export function SectionHead({
  eyebrow,
  title,
  action,
  className,
}: {
  eyebrow?: string
  title: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('mb-5 flex items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <h2 className="text-2xl font-semibold sm:text-[28px]">{title}</h2>
      </div>
      {action}
    </div>
  )
}
