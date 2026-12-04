// The hold timer: a thin ring that drains over 10 minutes and pulses amber under 60s.
// Time comes from the server (holdUntil + the clock offset measured on the hold response),
// so a laptop whose clock is a few minutes off still shows the right time.

import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import { useReducedMotion } from '@/motion/useReducedMotion'

export function useHoldClock(
  holdUntil: string | undefined,
  offsetMs: number,
  onExpire: () => void,
) {
  const end = holdUntil ? Date.parse(holdUntil) : NaN
  const [left, setLeft] = useState(() => (Number.isFinite(end) ? end - (Date.now() + offsetMs) : 0))
  const fired = useRef(false)
  const cb = useRef(onExpire)
  useEffect(() => {
    cb.current = onExpire
  })

  useEffect(() => {
    fired.current = false
    if (!Number.isFinite(end)) return
    const tick = () => {
      const ms = Math.max(0, end - (Date.now() + offsetMs))
      setLeft(ms)
      if (ms === 0 && !fired.current) {
        fired.current = true
        cb.current()
      }
    }
    tick()
    const t = window.setInterval(tick, 250)
    return () => clearInterval(t)
  }, [end, offsetMs])

  return Math.max(0, left)
}

export const formatClock = (ms: number) => {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function CountdownRing({
  leftMs,
  totalMs,
  size = 88,
  paused,
  pending,
  className,
}: {
  leftMs: number
  totalMs: number
  size?: number
  /** Stop the alarm once the order is paid. */
  paused?: boolean
  /** The outcome is unknown (the answer got lost): neutral, no alarm. */
  pending?: boolean
  className?: string
}) {
  const reduced = useReducedMotion()
  const r = size / 2 - 5
  const c = 2 * Math.PI * r
  const frac = Math.max(0, Math.min(1, leftMs / totalMs))
  const urgent = !paused && !pending && leftMs < 60_000
  const color = paused
    ? 'var(--ok)'
    : pending
      ? 'var(--ink-dim)'
      : urgent
        ? 'var(--warn)'
        : 'var(--brand)'

  return (
    <div
      className={cn('relative grid shrink-0 place-items-center', className)}
      style={{ width: size, height: size }}
      role="timer"
      aria-label={`Seats held for ${formatClock(leftMs)} more`}
    >
      <motion.div
        className="absolute inset-0 rounded-full"
        animate={
          urgent && !reduced
            ? { boxShadow: ['0 0 0 0 var(--warn)', '0 0 0 10px transparent'] }
            : { boxShadow: '0 0 0 0 transparent' }
        }
        transition={urgent ? { duration: 1, repeat: Infinity, ease: 'easeOut' } : undefined}
        style={{ opacity: 0.6 }}
      />
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--line)"
          strokeWidth={3}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={3}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{
            transition: 'stroke-dashoffset 250ms linear, stroke 300ms',
            filter: `drop-shadow(0 0 6px ${color})`,
          }}
        />
      </svg>
      <span
        className={cn(
          'mono absolute text-lg font-semibold tabular',
          urgent ? 'text-warn' : paused ? 'text-ok' : pending ? 'text-ink-dim' : 'text-ink',
        )}
      >
        {paused ? '✓' : pending ? '…' : formatClock(leftMs)}
      </span>
    </div>
  )
}
