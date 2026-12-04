import { animate, motion, useInView, type HTMLMotionProps, type Variants } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { cn } from '@/lib/cn'
import { dur, ease, springPop, staggerDelay } from './tokens'
import { useReducedMotion } from './useReducedMotion'

/** Fades + lifts its children in when they scroll into view. */
export function Reveal({
  children,
  delay = 0,
  y = 16,
  className,
  ...rest
}: { children: ReactNode; delay?: number; y?: number } & HTMLMotionProps<'div'>) {
  const reduced = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: reduced ? 0 : y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: reduced ? dur.base : dur.slow, ease: ease.out, delay }}
      {...rest}
    >
      {children}
    </motion.div>
  )
}

/** Container for <StaggerItem>s. Items arrive one after another (55ms apart, max 8 steps). */
export function Stagger({
  children,
  className,
  as = 'div',
}: {
  children: ReactNode
  className?: string
  as?: 'div' | 'ul'
}) {
  const Comp = as === 'ul' ? motion.ul : motion.div
  return (
    <Comp className={className} initial="hidden" animate="show">
      {children}
    </Comp>
  )
}

export function StaggerItem({
  children,
  className,
  index = 0,
  as = 'div',
}: {
  children: ReactNode
  className?: string
  /** Position in the list; items past the 8th arrive with the 8th. */
  index?: number
  as?: 'div' | 'li'
}) {
  const reduced = useReducedMotion()
  const Comp = as === 'li' ? motion.li : motion.div
  const variants: Variants = {
    hidden: { opacity: 0, y: reduced ? 0 : 14, scale: reduced ? 1 : 0.98 },
    show: {
      opacity: 1,
      y: 0,
      scale: 1,
      transition: {
        duration: reduced ? dur.base : dur.slow,
        ease: ease.out,
        delay: reduced ? 0 : 0.04 + staggerDelay(index),
      },
    },
  }
  return (
    <Comp className={className} variants={variants}>
      {children}
    </Comp>
  )
}

/** Per-route enter animation. Key it on the pathname. */
export function PageTransition({
  children,
  className,
  ref,
}: {
  children: ReactNode
  className?: string
  /** AnimatePresence's popLayout measures the leaving page through this. */
  ref?: Ref<HTMLDivElement>
}) {
  const reduced = useReducedMotion()
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={{ opacity: 0, y: reduced ? 0 : 10, filter: reduced ? 'none' : 'blur(4px)' }}
      // Clear the filter once the page is in: any filter, even blur(0px), makes this div the
      // containing block for position: fixed children (confetti, the scan sweep, mobile bars).
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
      exit={{ opacity: 0, y: reduced ? 0 : -6 }}
      transition={{ duration: reduced ? dur.base : dur.slow, ease: ease.out }}
    >
      {children}
    </motion.div>
  )
}

/** A button that presses in with spring-pop. All app buttons are built on this. */
export function PressableButton({ className, ...rest }: HTMLMotionProps<'button'>) {
  const reduced = useReducedMotion()
  return (
    <motion.button
      whileHover={reduced || rest.disabled ? undefined : { y: -1 }}
      whileTap={reduced || rest.disabled ? undefined : { scale: 0.96 }}
      transition={springPop}
      className={className}
      {...rest}
    />
  )
}

/**
 * Counts a number up from 0 when it scrolls into view. Uses tabular numbers.
 * `running` counts from the previous value instead (cart totals).
 */
export function CountUp({
  value,
  duration = 1.2,
  format = (n) => Math.round(n).toLocaleString('en-PK'),
  className,
  running = false,
}: {
  value: number
  duration?: number
  format?: (n: number) => string
  className?: string
  running?: boolean
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })
  const reduced = useReducedMotion()
  const [shown, setShown] = useState(0)
  const last = useRef(0)

  useEffect(() => {
    if (!inView || reduced) return
    const controls = animate(running ? last.current : 0, value, {
      duration,
      ease: ease.out,
      onUpdate: (n) => {
        last.current = n
        setShown(n)
      },
    })
    return () => controls.stop()
  }, [inView, value, duration, reduced, running])

  return (
    <span ref={ref} className={cn('tabular', className)}>
      {format(reduced ? value : shown)}
    </span>
  )
}
