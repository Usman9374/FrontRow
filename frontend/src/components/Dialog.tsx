import * as RDialog from '@radix-ui/react-dialog'
import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { dur, ease, springSoft } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { Icon } from './Icon'

interface BaseProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  className?: string
}

function Overlay() {
  return (
    <RDialog.Overlay asChild forceMount>
      <motion.div
        className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[3px]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: dur.base }}
      />
    </RDialog.Overlay>
  )
}

function CloseButton() {
  return (
    <RDialog.Close
      aria-label="Close"
      className="absolute top-4 right-4 grid size-8 place-items-center rounded-lg text-ink-dim transition-colors hover:bg-surface-2 hover:text-ink"
    >
      <Icon name="x" size={18} />
    </RDialog.Close>
  )
}

/** Centered modal. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
}: BaseProps) {
  const reduced = useReducedMotion()
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <RDialog.Portal forceMount>
            <Overlay />
            <RDialog.Content asChild forceMount>
              <motion.div
                className={cn(
                  'fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(92vw,480px)] overflow-y-auto overscroll-contain rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-3 sm:p-6',
                  className,
                )}
                initial={{
                  opacity: 0,
                  x: '-50%',
                  y: reduced ? '-50%' : '-46%',
                  scale: reduced ? 1 : 0.96,
                }}
                animate={{ opacity: 1, x: '-50%', y: '-50%', scale: 1 }}
                exit={{
                  opacity: 0,
                  x: '-50%',
                  y: reduced ? '-50%' : '-48%',
                  scale: reduced ? 1 : 0.98,
                }}
                transition={reduced ? { duration: dur.base } : springSoft}
              >
                <RDialog.Title className="pr-8 font-display text-2xl font-semibold tracking-tight">
                  {title}
                </RDialog.Title>
                {description ? (
                  <RDialog.Description className="mt-1.5 text-sm text-ink-dim">
                    {description}
                  </RDialog.Description>
                ) : (
                  <RDialog.Description className="sr-only">{title}</RDialog.Description>
                )}
                {children && <div className="mt-5">{children}</div>}
                {footer && <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div>}
                <CloseButton />
              </motion.div>
            </RDialog.Content>
          </RDialog.Portal>
        )}
      </AnimatePresence>
    </RDialog.Root>
  )
}

/** Side sheet on desktop (right), bottom sheet on small screens. */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  side = 'right',
}: BaseProps & { side?: 'right' | 'bottom' }) {
  const reduced = useReducedMotion()
  const from = side === 'right' ? { x: '100%' } : { y: '100%' }
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <RDialog.Portal forceMount>
            <Overlay />
            <RDialog.Content asChild forceMount>
              <motion.div
                className={cn(
                  'fixed z-50 flex flex-col border-line bg-surface shadow-3',
                  side === 'right'
                    ? 'inset-y-0 right-0 w-[min(92vw,420px)] border-l'
                    : 'inset-x-0 bottom-0 max-h-[85dvh] rounded-t-[var(--radius-card)] border-t',
                  className,
                )}
                initial={reduced ? { opacity: 0 } : from}
                animate={reduced ? { opacity: 1 } : { x: 0, y: 0 }}
                exit={reduced ? { opacity: 0 } : from}
                transition={reduced ? { duration: dur.base, ease: ease.out } : springSoft}
              >
                {side === 'bottom' && (
                  <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-line" />
                )}
                <div className="border-b border-line p-6">
                  <RDialog.Title className="pr-8 font-display text-xl font-semibold">
                    {title}
                  </RDialog.Title>
                  {description ? (
                    <RDialog.Description className="mt-1 text-sm text-ink-dim">
                      {description}
                    </RDialog.Description>
                  ) : (
                    <RDialog.Description className="sr-only">{title}</RDialog.Description>
                  )}
                </div>
                <div className="flex-1 overflow-y-auto p-6">{children}</div>
                {footer && <div className="flex gap-2 border-t border-line p-4">{footer}</div>}
                <CloseButton />
              </motion.div>
            </RDialog.Content>
          </RDialog.Portal>
        )}
      </AnimatePresence>
    </RDialog.Root>
  )
}
