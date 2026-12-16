// Save an event. The heart pops and throws a small burst when it fills (springPop), and
// simply fades when motion is reduced. Guests are sent to log in; staff roles don't see it.

import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useFavourites, useToggleFavourite } from '@/api/favourites'
import { toast } from '@/components/toasts'
import { useSession } from '@/features/auth/session'
import { cn } from '@/lib/cn'
import { springPop } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'

const HEART =
  'M12 20s-7-4.4-9.2-8.6C1.2 8.2 3.2 4.5 6.8 4.5c2.1 0 3.6 1.2 5.2 3 1.6-1.8 3.1-3 5.2-3 3.6 0 5.6 3.7 4 6.9C19 15.6 12 20 12 20Z'

export function HeartButton({
  eventId,
  size = 'md',
  className,
}: {
  eventId: number
  size?: 'md' | 'lg'
  className?: string
}) {
  const user = useSession((s) => s.user)
  const navigate = useNavigate()
  const location = useLocation()
  const favs = useFavourites()
  const toggle = useToggleFavourite()
  const reduced = useReducedMotion()
  const [burst, setBurst] = useState(0)

  if (user && user.role !== 'CUSTOMER') return null
  const on = !!favs.data?.ids.includes(eventId)
  const px = size === 'lg' ? 22 : 18

  const onClick = () => {
    if (!user) {
      toast.info('Log in to save events', 'Saved events show up under Saved in your account.')
      navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`)
      return
    }
    if (!on) setBurst((b) => b + 1)
    toggle.mutate(
      { id: eventId, on: !on },
      {
        onSuccess: () => toast.ok(on ? 'Removed from saved' : 'Saved for later'),
        onError: (e) => toast.err("Couldn't update saved events", (e as Error).message),
      },
    )
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={on ? 'Remove from saved events' : 'Save event'}
      title={on ? 'Saved' : 'Save'}
      className={cn(
        'relative grid place-items-center rounded-full border border-line bg-surface shadow-1 transition-colors',
        size === 'lg' ? 'size-12' : 'size-9',
        on ? 'text-err' : 'text-ink hover:text-err',
        className,
      )}
    >
      <motion.svg
        key={on ? 'on' : 'off'}
        width={px}
        height={px}
        viewBox="0 0 24 24"
        initial={reduced ? { opacity: 0.4 } : { scale: on ? 0.4 : 1 }}
        animate={reduced ? { opacity: 1 } : { scale: 1 }}
        transition={springPop}
        aria-hidden
      >
        <path
          d={HEART}
          fill={on ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </motion.svg>
      {!reduced && (
        <AnimatePresence>
          {burst > 0 && (
            <motion.span key={burst} className="pointer-events-none absolute inset-0" aria-hidden>
              {Array.from({ length: 7 }, (_, i) => {
                const a = (i / 7) * Math.PI * 2
                return (
                  <motion.span
                    key={i}
                    className="absolute top-1/2 left-1/2 size-1.5 rounded-full bg-err"
                    initial={{ x: '-50%', y: '-50%', opacity: 1, scale: 1 }}
                    animate={{
                      x: `calc(-50% + ${Math.cos(a) * 20}px)`,
                      y: `calc(-50% + ${Math.sin(a) * 20}px)`,
                      opacity: 0,
                      scale: 0.4,
                    }}
                    transition={{ duration: 0.5, ease: 'easeOut' }}
                    onAnimationComplete={() => i === 0 && setBurst(0)}
                  />
                )
              })}
            </motion.span>
          )}
        </AnimatePresence>
      )}
    </button>
  )
}
