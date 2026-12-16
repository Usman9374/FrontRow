// A FrontRow ticket (ROADMAP §2, signature 8): a perforated stub with the QR, a tilt that
// follows the pointer, and a holographic foil sheen on VIP tickets.

import { motion, useMotionTemplate, useMotionValue, useSpring, useTransform } from 'motion/react'
import { QRCodeSVG } from 'qrcode.react'
import { useSyncExternalStore, type PointerEvent } from 'react'
import type { Ticket } from '@/api/schemas'
import { TierChip } from '@/components/TierChip'
import { CATEGORY, thumbOf } from '@/components/categories'
import { Photo } from '@/ui/Photo'
import { Wordmark } from '@/ui/Brand'
import { cn } from '@/lib/cn'
import { formatDate, formatPrice, formatTime } from '@/lib/format'
import { useReducedMotion } from '@/motion/useReducedMotion'

const STATUS_STAMP: Record<Ticket['status'], string | null> = {
  VALID: null,
  USED: 'Used',
  CANCELLED: 'Cancelled',
}

const NARROW = '(max-width: 639px)'
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(NARROW)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}
/** Phones: the big ticket stacks, and the stub tears off along the bottom. */
const useNarrow = () => useSyncExternalStore(subscribe, () => window.matchMedia(NARROW).matches)

export function TicketCard({
  ticket,
  size = 'sm',
  tilt = false,
  shake = false,
  className,
}: {
  ticket: Ticket
  size?: 'sm' | 'lg'
  /** Follow the pointer in 3D. */
  tilt?: boolean
  /** A haptic-style shake on the QR (the success moment). */
  shake?: boolean
  className?: string
}) {
  const reduced = useReducedMotion()
  const lg = size === 'lg'
  const vip = ticket.tierKey === 'vip'
  const stamp = STATUS_STAMP[ticket.status]
  const e = ticket.event
  const stacked = useNarrow() && lg
  const stubW = lg ? '13rem' : '8.5rem'
  const stubH = '16rem'

  // Pointer position, 0..1 on each axis, smoothed.
  const px = useMotionValue(0.5)
  const py = useMotionValue(0.5)
  const sx = useSpring(px, { stiffness: 180, damping: 22 })
  const sy = useSpring(py, { stiffness: 180, damping: 22 })
  const rotateY = useTransform(sx, [0, 1], [-9, 9])
  const rotateX = useTransform(sy, [0, 1], [7, -7])
  const foilPos = useTransform(sx, [0, 1], [0, 100])
  const shineX = useTransform(sx, (v) => `${v * 100}%`)
  const shineY = useTransform(sy, (v) => `${v * 100}%`)
  const foilBg = useMotionTemplate`${foilPos}% 50%`
  const shine = useMotionTemplate`radial-gradient(420px circle at ${shineX} ${shineY}, rgb(254 252 246 / 0.16), transparent 45%)`
  const canTilt = tilt && !reduced

  const onMove = (ev: PointerEvent<HTMLDivElement>) => {
    if (!canTilt && !vip) return
    const r = ev.currentTarget.getBoundingClientRect()
    px.set((ev.clientX - r.left) / r.width)
    py.set((ev.clientY - r.top) / r.height)
  }
  const onLeave = () => {
    px.set(0.5)
    py.set(0.5)
  }

  // Two notches where the stub tears off: transparent circles cut out of the card.
  const notch = lg ? 13 : 10
  const at = stacked
    ? [`0 calc(100% - ${stubH})`, `100% calc(100% - ${stubH})`]
    : [`calc(100% - ${stubW}) 0`, `calc(100% - ${stubW}) 100%`]
  const mask = at
    .map((p) => `radial-gradient(circle ${notch}px at ${p}, #0000 98%, #000)`)
    .join(', ')

  return (
    <div className={cn('[perspective:1100px]', className)}>
      <motion.div
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        style={{
          rotateX: canTilt ? rotateX : 0,
          rotateY: canTilt ? rotateY : 0,
          WebkitMask: mask,
          mask,
          WebkitMaskComposite: 'source-in',
          maskComposite: 'intersect',
          ...(stacked
            ? { gridTemplateRows: `auto ${stubH}` }
            : { gridTemplateColumns: `minmax(0,1fr) ${stubW}` }),
        }}
        className={cn(
          'relative grid overflow-hidden rounded-[22px] border border-line bg-surface shadow-2 [transform-style:preserve-3d]',
          ticket.status !== 'VALID' && 'saturate-[0.35]',
        )}
      >
        {/* Main part: a boarding pass for the event. */}
        <div className={cn('relative min-w-0', lg ? 'p-6 sm:p-7' : 'p-4')}>
          <div className="flex items-center justify-between gap-2 text-[10px] font-medium tracking-[0.12em] text-ink-dim uppercase">
            <span className="flex items-center gap-1.5">
              <Wordmark className="h-[11px] text-ink" />
              <span>Admit one</span>
            </span>
            <span className="h-px flex-1 border-t border-dashed border-line-strong" />
            <span className="flex items-center gap-1.5">
              {CATEGORY[e.category].label}
              <span className="size-1.5 rounded-full bg-ink-dim" />
            </span>
          </div>

          <div className={cn('flex items-center gap-3', lg ? 'mt-5' : 'mt-3')}>
            <Photo
              src={thumbOf(e.posterUrl)}
              className={cn('shrink-0 rounded-xl', lg ? 'size-16' : 'size-11')}
            />
            <div className="min-w-0">
              <h3
                className={cn(
                  'leading-tight font-semibold tracking-tight text-balance',
                  lg ? 'text-2xl sm:text-3xl' : 'line-clamp-2 text-base',
                )}
              >
                {e.title}
              </h3>
              <p className={cn('mt-0.5 truncate text-ink-dim', lg ? 'text-sm' : 'text-[11px]')}>
                {e.venueName}, {e.city}
              </p>
            </div>
          </div>

          <dl
            className={cn(
              'grid grid-cols-4 gap-2 rounded-2xl bg-mine-soft text-mine',
              lg ? 'mt-6 p-4' : 'mt-3 p-2.5',
            )}
          >
            {(
              [
                [
                  'Date',
                  new Date(e.startsAt).toLocaleDateString('en-PK', {
                    day: 'numeric',
                    month: 'short',
                  }),
                ],
                [
                  'Doors',
                  formatTime(new Date(new Date(e.startsAt).getTime() - 3_600_000).toISOString()),
                ],
                ticket.seatLabel ? ['Row', ticket.row] : ['Entry', 'Stand'],
                ticket.seatLabel ? ['Seat', ticket.seatLabel] : ['Spot', 'Any'],
              ] as [string, string | null][]
            ).map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-[10px] tracking-wide uppercase opacity-70">{k}</dt>
                <dd className={cn('truncate font-semibold tabular', lg ? 'text-xl' : 'text-sm')}>
                  {v}
                </dd>
              </div>
            ))}
          </dl>

          <div className={cn('flex flex-wrap items-center gap-2', lg ? 'mt-5' : 'mt-3')}>
            <TierChip tier={ticket.tierKey} label={ticket.tierName} />
            <span className={cn('truncate text-ink-dim', lg ? 'text-xs' : 'text-[11px]')}>
              {ticket.zoneName}
            </span>
            {lg && (
              <span className="ml-auto text-xs text-ink-dim">
                {ticket.holderName} · {ticket.bookingRef}
              </span>
            )}
          </div>
          <span className="sr-only">
            {formatDate(e.startsAt)} {formatTime(e.startsAt)}
          </span>
        </div>

        {/* Stub */}
        <div
          className={cn(
            'relative flex flex-col items-center justify-center border-dashed border-line-strong bg-surface-2',
            stacked ? 'border-t-2' : 'border-l-2',
            lg ? 'gap-3 p-5' : 'gap-2 p-3',
          )}
        >
          <motion.div
            className="rounded-xl bg-surface p-2 shadow-1"
            animate={
              shake && !reduced
                ? { x: [0, -6, 6, -5, 5, -2, 2, 0], rotate: [0, -2, 2, -1, 1, 0] }
                : undefined
            }
            transition={{ duration: 0.6, delay: 1.1 }}
          >
            <QRCodeSVG
              value={ticket.qrPayload}
              size={lg ? 152 : 84}
              level="M"
              bgColor="#fefcf6"
              fgColor="#162a2c"
              aria-label={`QR code for ticket ${ticket.code}`}
              role="img"
            />
          </motion.div>
          <p className={cn('font-semibold tracking-wider tabular', lg ? 'text-sm' : 'text-[11px]')}>
            {ticket.code}
          </p>
          {lg && <p className="mono text-xs text-ink-dim">{formatPrice(ticket.price)}</p>}
        </div>

        {/* VIP holographic foil + a soft shine that follows the pointer. */}
        {vip && (
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-0 mix-blend-color-dodge"
            style={{
              opacity: 0.32,
              backgroundImage:
                'linear-gradient(115deg, transparent 20%, #ff7ab6 32%, #ffd36e 40%, #7affc4 48%, #7ab8ff 56%, #c77aff 64%, transparent 76%)',
              backgroundSize: '250% 100%',
              backgroundPosition: foilBg,
            }}
          />
        )}
        {(canTilt || vip) && (
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ background: shine }}
          />
        )}

        {stamp && (
          <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
            <span
              className={cn(
                'mono -rotate-12 rounded-lg border-2 px-4 py-1 font-bold tracking-[0.3em] uppercase',
                lg ? 'text-3xl' : 'text-lg',
                ticket.status === 'CANCELLED'
                  ? 'border-err text-err'
                  : 'border-ink-dim text-ink-dim',
              )}
            >
              {stamp}
            </span>
          </div>
        )}
      </motion.div>
      <span className="sr-only">
        Ticket {ticket.code}, {ticket.status.toLowerCase()}.
      </span>
    </div>
  )
}
