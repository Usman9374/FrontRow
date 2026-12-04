// Signature moment 9: a full-screen sweep in the result colour, and on ACCEPTED the
// ticket stub tears off and falls away. Motion off: a plain fade.

import { AnimatePresence, motion } from 'motion/react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { ScanResponse } from '@/api/schemas'
import { Icon } from '@/components/Icon'
import { TIERS } from '@/components/tiers'
import { formatTime } from '@/lib/format'
import { ease } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'

const LOOK = {
  ACCEPTED: { bg: 'var(--ok)', icon: 'check', word: 'Accepted' },
  DUPLICATE: { bg: 'var(--warn)', icon: 'alert', word: 'Duplicate' },
  REJECTED: { bg: 'var(--err)', icon: 'x', word: 'Rejected' },
} as const

export function ScanSweep({
  scan,
  onDone,
}: {
  scan: (ScanResponse & { key: number }) | null
  onDone: () => void
}) {
  const reduced = useReducedMotion()

  useEffect(() => {
    if (!scan) return
    const t = setTimeout(onDone, scan.result === 'ACCEPTED' ? 2200 : 3200)
    const key = (e: KeyboardEvent) => (e.key === 'Escape' || e.key === 'Enter') && onDone()
    window.addEventListener('keydown', key)
    return () => {
      clearTimeout(t)
      window.removeEventListener('keydown', key)
    }
  }, [scan, onDone])

  return createPortal(
    <AnimatePresence>
      {scan && (
        <motion.div
          key={scan.key}
          role="alertdialog"
          aria-live="assertive"
          aria-label={`${LOOK[scan.result].word}. ${scan.reason}`}
          onClick={onDone}
          className="fixed inset-0 z-[60] grid cursor-pointer place-items-center overflow-hidden px-6 text-center text-[#07080C]"
          style={{ background: LOOK[scan.result].bg }}
          initial={reduced ? { opacity: 0 } : { clipPath: 'inset(0 100% 0 0)' }}
          animate={reduced ? { opacity: 1 } : { clipPath: 'inset(0 0% 0 0)' }}
          exit={reduced ? { opacity: 0 } : { clipPath: 'inset(0 0 0 100%)' }}
          transition={{ duration: reduced ? 0.15 : 0.42, ease: ease.inOut }}
        >
          <div className="max-w-lg">
            <motion.div
              className="mx-auto grid size-24 place-items-center rounded-full bg-black/12"
              initial={reduced ? false : { scale: 0.4, rotate: -20 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 18, delay: 0.2 }}
            >
              <Icon name={LOOK[scan.result].icon} size={56} strokeWidth={2.6} />
            </motion.div>
            <p className="mt-6 text-6xl font-bold tracking-tight sm:text-7xl">
              {LOOK[scan.result].word}
            </p>
            <p className="mt-3 text-lg font-medium opacity-80">{scan.reason}</p>
            {scan.ticket && (
              <p className="mono mt-2 text-sm opacity-70">
                {scan.ticket.holderName} · {scan.ticket.code}
              </p>
            )}
            {scan.result === 'DUPLICATE' && scan.firstScannedAt && (
              <p className="mt-1 text-sm opacity-70">
                First let in at {formatTime(scan.firstScannedAt)}
              </p>
            )}

            {scan.result === 'ACCEPTED' && scan.ticket && (
              <div className="relative mx-auto mt-8 h-24 w-72">
                {/* The kept half of the ticket. */}
                <div className="absolute inset-y-0 left-0 w-[70%] rounded-l-2xl bg-black/15 p-3 text-left">
                  <p className="text-xs font-semibold tracking-wide uppercase opacity-70">
                    {scan.ticket.tierName}
                  </p>
                  <p className="text-sm font-semibold">
                    {scan.ticket.seatLabel ? `Seat ${scan.ticket.seatLabel}` : 'Standing'}
                  </p>
                  <p className="text-xs opacity-70">{scan.ticket.zoneName}</p>
                </div>
                {/* The stub: tears along the perforation and drops. */}
                <motion.div
                  className="absolute inset-y-0 right-0 w-[30%] rounded-r-2xl border-l-2 border-dashed border-black/30 p-3"
                  style={{
                    background: TIERS[scan.ticket.tierKey].color,
                    transformOrigin: '0% 100%',
                  }}
                  initial={{ rotate: 0, y: 0, opacity: 1 }}
                  animate={
                    reduced
                      ? { opacity: 0.4 }
                      : { rotate: [0, -4, 24], y: [0, -2, 220], opacity: [1, 1, 0] }
                  }
                  transition={{ duration: 1.1, delay: 0.7, times: [0, 0.2, 1], ease: 'easeIn' }}
                >
                  <Icon name="ticket" size={22} />
                </motion.div>
              </div>
            )}
            <p className="mt-8 text-xs opacity-60">Tap or press Enter to scan the next ticket</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
