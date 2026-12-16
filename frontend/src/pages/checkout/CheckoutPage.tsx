// /checkout/:holdId — the business transaction (Select → Hold → Pay → Ready).
//
// Safety rules shown here (brief T09–T11):
//   - The seats are held on the server for 10 minutes; the ring counts down from the
//     server's clock, and expiry sends you back to the map.
//   - One client_request_id per checkout, kept in sessionStorage. Every submit and retry
//     reuses it, so a retry after a lost response returns the booking that was already
//     made ("already booked, here's your ticket") instead of charging twice.
//   - A declined payment leaves no booking and no held seats behind.

import { zodResolver } from '@hookform/resolvers/zod'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { bookingApi, useHold } from '@/api/booking'
import { ApiError } from '@/api/client'
import {
  Attendee,
  type Booking,
  type BookingBody,
  type PaymentToken,
  type PromoResult,
} from '@/api/schemas'
import { Badge, Skeleton } from '@/components/Badge'
import { Photo } from '@/ui/Photo'
import { thumbOf } from '@/components/categories'
import { Button } from '@/components/Button'
import { Icon, type IconName } from '@/components/Icon'
import { Input } from '@/components/Input'
import { Container } from '@/components/PageHeader'
import { ErrorState } from '@/components/States'
import { TierChip } from '@/components/TierChip'
import { toast } from '@/components/toasts'
import { useSession } from '@/features/auth/session'
import { Confetti } from '@/features/booking/Confetti'
import { CountdownRing, useHoldClock } from '@/features/booking/CountdownRing'
import { forgetRequestId, requestIdFor } from '@/features/booking/requestId'
import { useSelection } from '@/features/booking/selection'
import { StepBar } from '@/features/booking/StepBar'
import { TicketCard } from '@/features/tickets/TicketCard'
import { cn } from '@/lib/cn'
import { formatDate, formatPrice, formatTime } from '@/lib/format'
import { CountUp, Reveal } from '@/motion/primitives'
import { dur, ease, springSoft } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'

const HOLD_MS = 10 * 60_000
/** Give up waiting for the server after this long and offer a safe retry. */
const CLIENT_TIMEOUT_MS = 8000

type Phase = 'form' | 'paying' | 'timeout' | 'declined' | 'failed' | 'done'

const PAYMENTS: { token: PaymentToken; icon: IconName; title: string; sub: string }[] = [
  { token: 'tok_ok', icon: 'check', title: 'Visa •••• 4242', sub: 'Test card: approves' },
  {
    token: 'tok_decline',
    icon: 'x',
    title: 'Mastercard •••• 0002',
    sub: 'Test card: bank declines',
  },
  {
    token: 'tok_timeout',
    icon: 'alert',
    title: 'JazzCash wallet',
    sub: 'Test wallet: the answer gets lost on the way back',
  },
]

export function CheckoutPage() {
  const { holdId = '' } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const user = useSession((s) => s.user)!
  const hold = useHold(holdId)
  const [phase, setPhase] = useState<Phase>('form')
  const [result, setResult] = useState<Booking | null>(null)
  const [failure, setFailure] = useState<ApiError | null>(null)
  const [payment, setPayment] = useState<PaymentToken>('tok_ok')
  const [promo, setPromo] = useState<PromoResult | null>(null)
  const [promoInput, setPromoInput] = useState('')
  const [promoError, setPromoError] = useState<string | undefined>()
  const [promoBusy, setPromoBusy] = useState(false)
  const lastBody = useRef<BookingBody | null>(null)
  const noticeRef = useRef<HTMLDivElement>(null)

  // A timeout or failure notice appears above the form: bring it into view.
  useEffect(() => {
    if (phase !== 'timeout' && phase !== 'declined' && phase !== 'failed') return
    const t = window.setTimeout(
      () => noticeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      80,
    )
    return () => clearTimeout(t)
  }, [phase])

  // Made when checkout starts; the same id for every submit and retry of this hold.
  // Only an IDEMPOTENCY_CONFLICT (the id was used for a different order) mints a new one.
  const [idRound, setIdRound] = useState(0)
  const requestId = useMemo(() => {
    void idRound // a new round has forgotten the old id, so this makes a fresh one
    return requestIdFor(holdId)
  }, [holdId, idRound])

  const form = useForm<Attendee>({
    resolver: zodResolver(Attendee),
    defaultValues: { fullName: user.fullName, email: user.email, phone: '' },
  })

  const h = hold.data
  const active = h?.status === 'ACTIVE'
  const holdGone =
    (hold.isError && (hold.error as ApiError).status === 404) ||
    (!!h && !active && phase !== 'done' && phase !== 'declined')

  // A hold that has ended can't be reused: forget it so "Continue" on the map makes a new one.
  useEffect(() => {
    if (!holdGone) return
    const sel = useSelection.getState()
    if (sel.hold?.holdId === holdId) sel.setHold(null)
    forgetRequestId(holdId)
  }, [holdGone, holdId])
  const eventId = h?.eventId
  const leftMs = useHoldClock(active ? h.holdUntil : undefined, h?.clockOffset ?? 0, () => {
    if (phase !== 'form' && phase !== 'failed') return // the server decides once we've paid
    useSelection.getState().setHold(null)
    toast.err('Your hold ran out', 'The seats went back on sale. Pick them again to continue.')
    navigate(`/events/${eventId}/seats`, { replace: true })
  })

  const subtotal = h?.subtotal ?? 0
  const discount = promo?.discount ?? 0
  const total = subtotal - discount

  const applyPromo = async () => {
    if (!h || !promoInput.trim()) return
    setPromoBusy(true)
    setPromoError(undefined)
    try {
      setPromo(
        await bookingApi.validatePromo({
          code: promoInput,
          eventId: h.eventId,
          subtotal: h.subtotal,
        }),
      )
    } catch (e) {
      setPromoError((e as ApiError).message)
    } finally {
      setPromoBusy(false)
    }
  }

  /** Send (or re-send) the booking. A retry sends the exact same body and request id. */
  const send = async (body: BookingBody) => {
    lastBody.current = body
    setPhase('paying')
    setFailure(null)
    const ctrl = new AbortController()
    let timedOut = false
    const timer = window.setTimeout(() => {
      timedOut = true
      ctrl.abort()
    }, CLIENT_TIMEOUT_MS)
    try {
      const booking = await bookingApi.book(body, ctrl.signal)
      clearTimeout(timer)
      finish(booking)
    } catch (e) {
      clearTimeout(timer)
      if (timedOut) {
        setPhase('timeout')
        return
      }
      const err = e as ApiError
      if (err.code === 'VALIDATION' && err.field?.startsWith('attendee.')) {
        form.setError(err.field.slice(9) as keyof Attendee, { message: err.message })
        setPhase('form')
        return
      }
      if (err.code === 'PROMO_INVALID') {
        setPromo(null)
        setPromoError(err.message)
        setPhase('form')
        return
      }
      setFailure(err)
      if (err.code === 'IDEMPOTENCY_CONFLICT') {
        // That id belongs to a different order: start a fresh one so Pay works again.
        forgetRequestId(holdId)
        setIdRound((n) => n + 1)
      }
      if (
        err.code === 'PAYMENT_DECLINED' ||
        err.code === 'HOLD_EXPIRED' ||
        err.code === 'HOLD_NOT_FOUND'
      ) {
        // Nothing is held any more: forget the hold so "back to map" starts clean.
        useSelection.getState().setHold(null)
        void qc.invalidateQueries({ queryKey: ['hold', holdId] })
        setPhase('declined')
      } else setPhase('failed')
    }
  }

  const finish = (booking: Booking) => {
    setResult(booking)
    setPhase('done')
    forgetRequestId(holdId)
    const sel = useSelection.getState()
    sel.setHold(null)
    sel.clear()
    void qc.invalidateQueries({ queryKey: ['tickets'] })
    void qc.invalidateQueries({ queryKey: ['bookings'] })
    void qc.invalidateQueries({ queryKey: ['event', booking.eventId] })
    if (booking.replayed)
      toast.info('Already booked', 'That order went through the first time. Here are your tickets.')
    else toast.ok('Booking confirmed', `${booking.ref} · ${formatPrice(booking.total)}`)
  }

  const onSubmit = form.handleSubmit((attendee) => {
    if (!h) return
    void send({
      clientRequestId: requestId,
      holdId: h.holdId,
      eventId: h.eventId,
      attendee,
      promoCode: promo?.code ?? null,
      paymentToken: payment,
    })
  })

  const changeSeats = () => {
    useSelection.getState().releaseHold()
    navigate(`/events/${h?.eventId}/seats`)
  }

  // ── Render ───────────────────────────────────────────────────────────────────────

  if (hold.isError && !holdGone) {
    return (
      <Container size="3xl" className="pt-12">
        <ErrorState
          title="Couldn’t load your checkout"
          body={(hold.error as Error).message}
          action={<Button onClick={() => void hold.refetch()}>Try again</Button>}
        />
      </Container>
    )
  }

  if (holdGone) {
    const status = h?.status
    return (
      <Container size="3xl" className="pt-12">
        <ErrorState
          title={
            status === 'CONVERTED'
              ? 'This order is already complete'
              : status === 'EXPIRED'
                ? 'Your hold ran out'
                : 'This hold has ended'
          }
          body={
            status === 'CONVERTED'
              ? 'These seats were booked. Your tickets are in your wallet.'
              : hold.isError
                ? (hold.error as Error).message
                : 'The seats went back on sale. Pick them again to continue.'
          }
          action={
            status === 'CONVERTED' ? (
              <Button onClick={() => navigate('/me/tickets')}>Open my tickets</Button>
            ) : (
              <Button onClick={() => navigate(h ? `/events/${h.eventId}/seats` : '/events')}>
                Back to the seat map
              </Button>
            )
          }
        />
      </Container>
    )
  }

  const step = phase === 'done' ? 3 : 2

  return (
    <Container size="6xl" className="pt-6 pb-28 md:pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          {h && (phase === 'form' || phase === 'failed') && (
            <button
              type="button"
              onClick={changeSeats}
              className="mb-1 inline-flex items-center gap-1 text-xs text-ink-dim hover:text-ink"
            >
              <Icon name="chevron-right" size={14} className="rotate-180" /> Change seats
            </button>
          )}
          <h1 className="text-3xl font-bold sm:text-4xl">
            {phase === 'done' ? 'You’re going!' : 'Checkout'}
          </h1>
        </div>
        <StepBar current={step} className="w-full max-w-md" />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {phase === 'done' && result ? (
          <Success key="done" booking={result} />
        ) : (
          <motion.div
            key="form"
            className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]"
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: dur.base }}
          >
            <div className="space-y-5">
              <AnimatePresence initial={false}>
                {(phase === 'timeout' || phase === 'declined' || phase === 'failed') && (
                  <motion.div
                    ref={noticeRef}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: dur.slow, ease: ease.out }}
                  >
                    {phase === 'timeout' ? (
                      <Notice
                        tone="warn"
                        icon="alert"
                        title="No answer from the server"
                        body="Your payment may or may not have gone through. Retrying is safe: we send the same request id, so you can never be charged twice."
                        action={
                          <Button onClick={() => lastBody.current && send(lastBody.current)}>
                            Retry safely
                          </Button>
                        }
                      />
                    ) : phase === 'declined' ? (
                      <Notice
                        tone="err"
                        icon="x"
                        title={
                          failure?.code === 'PAYMENT_DECLINED' ? 'Payment declined' : 'Hold ended'
                        }
                        body={failure?.message}
                        action={
                          <Button onClick={() => navigate(`/events/${h?.eventId}/seats`)}>
                            Back to the seat map
                          </Button>
                        }
                      />
                    ) : (
                      <Notice
                        tone="err"
                        icon="alert"
                        title={
                          failure?.code === 'IDEMPOTENCY_CONFLICT'
                            ? 'This request id was already used'
                            : 'Booking failed'
                        }
                        body={
                          failure?.code === 'IDEMPOTENCY_CONFLICT'
                            ? `${failure.message} We’ve made a new request id for this order, so you can pay again.`
                            : failure?.message
                        }
                        action={
                          <Button variant="outline" onClick={() => setPhase('form')}>
                            Back to the form
                          </Button>
                        }
                      />
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              <form
                id="checkout"
                onSubmit={onSubmit}
                noValidate
                className={cn(
                  'space-y-5 transition-opacity',
                  (phase === 'paying' || phase === 'declined') && 'pointer-events-none opacity-60',
                )}
              >
                <Section n={1} title="Who’s going" sub="Tickets are issued in this name.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Full name"
                      autoComplete="name"
                      {...form.register('fullName')}
                      error={form.formState.errors.fullName?.message}
                    />
                    <Input
                      label="Email"
                      type="email"
                      autoComplete="email"
                      {...form.register('email')}
                      error={form.formState.errors.email?.message}
                    />
                    <Input
                      label="Mobile number"
                      type="tel"
                      autoComplete="tel"
                      inputMode="tel"
                      placeholder="03001234567"
                      hint="For gate-day updates. We never share it."
                      {...form.register('phone')}
                      error={form.formState.errors.phone?.message}
                    />
                  </div>
                </Section>

                <Section n={2} title="Promo code" sub="Try FRONTROW10 or WELCOME500.">
                  {promo ? (
                    <div className="flex items-center justify-between rounded-xl border border-ok/40 bg-ok/10 px-4 py-3">
                      <div>
                        <p className="mono font-semibold text-ok">{promo.code}</p>
                        <p className="text-xs text-ink-dim">
                          {promo.kind === 'PERCENT'
                            ? `${promo.amount}% off`
                            : `${formatPrice(promo.amount)} off`}{' '}
                          · you save {formatPrice(promo.discount)}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setPromo(null)
                          setPromoInput('')
                        }}
                      >
                        Remove
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2">
                      <div className="flex-1">
                        <Input
                          aria-label="Promo code"
                          placeholder="ENTER CODE"
                          className="mono uppercase"
                          value={promoInput}
                          onChange={(e) => {
                            setPromoInput(e.target.value)
                            setPromoError(undefined)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              void applyPromo()
                            }
                          }}
                          error={promoError}
                        />
                      </div>
                      <Button
                        variant="outline"
                        className="h-11"
                        loading={promoBusy}
                        disabled={!promoInput.trim()}
                        onClick={applyPromo}
                      >
                        Apply
                      </Button>
                    </div>
                  )}
                </Section>

                <Section
                  n={3}
                  title="Payment"
                  sub="Simulated: pick how the test payment should behave."
                >
                  <div role="radiogroup" aria-label="Payment method" className="grid gap-2">
                    {PAYMENTS.map((p) => (
                      <button
                        key={p.token}
                        type="button"
                        role="radio"
                        aria-checked={payment === p.token}
                        onClick={() => setPayment(p.token)}
                        className={cn(
                          'flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors',
                          payment === p.token
                            ? 'border-brand bg-brand/8 shadow-[0_0_0_3px_var(--brand-glow)]'
                            : 'border-line hover:border-ink-dim/50',
                        )}
                      >
                        <span
                          className={cn(
                            'grid size-5 place-items-center rounded-full border-2',
                            payment === p.token ? 'border-brand' : 'border-line',
                          )}
                        >
                          {payment === p.token && (
                            <motion.span
                              layoutId="pay-dot"
                              className="size-2.5 rounded-full bg-brand"
                              transition={springSoft}
                            />
                          )}
                        </span>
                        <span className="flex-1">
                          <span className="block text-sm font-medium">{p.title}</span>
                          <span className="block text-xs text-ink-dim">{p.sub}</span>
                        </span>
                        <Icon name={p.icon} size={16} className="text-ink-dim" />
                      </button>
                    ))}
                  </div>
                </Section>
              </form>
            </div>

            <aside className="lg:sticky lg:top-24 lg:self-start">
              <Summary
                hold={h}
                leftMs={leftMs}
                subtotal={subtotal}
                discount={discount}
                total={total}
                promoCode={promo?.code}
                requestId={requestId}
                phase={phase}
              />
            </aside>
          </motion.div>
        )}
      </AnimatePresence>
    </Container>
  )
}

function Section({
  n,
  title,
  sub,
  children,
}: {
  n: number
  title: string
  sub?: string
  children: React.ReactNode
}) {
  return (
    <Reveal className="rounded-[var(--radius-card)] border border-line bg-surface p-5 sm:p-6">
      <div className="mb-4 flex items-baseline gap-3">
        <span className="mono text-xs text-brand">0{n}</span>
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {sub && <p className="text-xs text-ink-dim">{sub}</p>}
        </div>
      </div>
      {children}
    </Reveal>
  )
}

function Notice({
  tone,
  icon,
  title,
  body,
  action,
}: {
  tone: 'warn' | 'err'
  icon: IconName
  title: string
  body?: string
  action?: React.ReactNode
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-start gap-4 rounded-[var(--radius-card)] border p-5',
        tone === 'warn' ? 'border-warn/40 bg-warn/10' : 'border-err/40 bg-err/10',
      )}
    >
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-xl',
          tone === 'warn' ? 'bg-warn/20 text-warn' : 'bg-err/20 text-err',
        )}
      >
        <Icon name={icon} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {body && <p className="mt-1 text-sm text-ink-dim">{body}</p>}
      </div>
      {action}
    </div>
  )
}

function Summary({
  hold,
  leftMs,
  subtotal,
  discount,
  total,
  promoCode,
  requestId,
  phase,
}: {
  hold: ReturnType<typeof useHold>['data']
  leftMs: number
  subtotal: number
  discount: number
  total: number
  promoCode?: string
  requestId: string
  phase: Phase
}) {
  const reduced = useReducedMotion()
  if (!hold)
    return (
      <div className="space-y-3 rounded-[var(--radius-card)] border border-line bg-surface p-5">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-6 w-1/2" />
      </div>
    )
  const e = hold.event
  const paying = phase === 'paying'
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-1">
      <Photo src={thumbOf(e.posterUrl)} className="h-28 w-full" />
      <div className="relative p-5">
        <div className="flex items-center gap-4">
          <CountdownRing
            leftMs={phase === 'declined' ? 0 : leftMs}
            totalMs={HOLD_MS}
            size={76}
            pending={phase === 'timeout'}
          />
          <div className="min-w-0">
            <p className="text-xs text-ink-dim">
              {phase === 'declined'
                ? 'Seats released'
                : leftMs < 60_000
                  ? 'Hurry: your hold is about to end'
                  : 'Seats held for you'}
            </p>
            <p
              className="truncate text-lg leading-tight font-semibold tracking-tight"
              title={e.title}
            >
              {e.title}
            </p>
            <p className="mono mt-0.5 text-[11px] text-ink-dim">
              {formatDate(e.startsAt)} · {formatTime(e.startsAt)}
            </p>
          </div>
        </div>
      </div>

      <ul className="space-y-1.5 px-5 pt-4">
        {hold.items.map((it) => (
          <li
            key={it.seatId ?? it.zoneId}
            className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2"
          >
            <span
              className="h-8 w-1 shrink-0 rounded-full"
              style={{ background: `var(--tier-${it.tierKey})` }}
            />
            <span className="min-w-0 flex-1">
              <span className="mono block text-sm font-semibold">
                {it.seatLabel ?? `${it.qty} × Standing`}
              </span>
              <span className="block truncate text-xs text-ink-dim">
                {it.row ? `Row ${it.row} · ` : ''}
                {it.zoneName}
              </span>
            </span>
            <span className="mono text-sm">{formatPrice(it.unitPrice * it.qty)}</span>
          </li>
        ))}
      </ul>

      <dl className="space-y-1.5 px-5 pt-4 text-sm">
        <div className="flex justify-between text-ink-dim">
          <dt>Subtotal</dt>
          <dd className="mono">{formatPrice(subtotal)}</dd>
        </div>
        <AnimatePresence initial={false}>
          {discount > 0 && (
            <motion.div
              className="flex justify-between text-ok"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
            >
              <dt>Promo {promoCode}</dt>
              <dd className="mono">−{formatPrice(discount)}</dd>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="flex items-end justify-between border-t border-line pt-3">
          <dt className="text-ink-dim">Total</dt>
          <dd className="mono text-2xl font-semibold">
            Rs <CountUp value={Math.round(total / 100)} duration={0.5} running />
          </dd>
        </div>
      </dl>

      <div className="p-5">
        <Button
          type="submit"
          form="checkout"
          size="lg"
          className="w-full"
          loading={paying}
          disabled={phase !== 'form' && phase !== 'failed'}
        >
          {paying ? 'Contacting your bank…' : `Pay ${formatPrice(total)}`}
        </Button>
        <AnimatePresence>
          {paying && !reduced && (
            <motion.div
              className="mt-3 h-1 overflow-hidden rounded-full bg-surface-2"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <motion.div
                className="h-full w-1/3 rounded-full bg-brand"
                animate={{ x: ['-100%', '300%'] }}
                transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
              />
            </motion.div>
          )}
        </AnimatePresence>
        <p
          className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-ink-dim"
          title="client_request_id: sent with every submit and retry of this checkout"
        >
          <Icon name="lock" size={12} /> Request id{' '}
          <span className="mono text-ink">{requestId.slice(0, 8)}</span>
        </p>
      </div>
    </div>
  )
}

/** Ready: the first ticket prints out of a slot, confetti in the tier color. */
function Success({ booking }: { booking: Booking }) {
  const navigate = useNavigate()
  const reduced = useReducedMotion()
  const [first, ...rest] = booking.tickets
  const colors = useMemo(
    () => [
      ...new Set(booking.items.map((i) => `var(--tier-${i.tierKey})`)),
      'var(--brand)',
      '#ffffff',
    ],
    [booking.items],
  )
  const [fire, setFire] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setFire(true), reduced ? 0 : 900)
    return () => clearTimeout(t)
  }, [reduced])

  return (
    <motion.div
      className="mx-auto mt-10 max-w-3xl"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: dur.slow }}
    >
      <Confetti colors={colors} fire={fire} />
      {booking.replayed && (
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-brand/40 bg-brand/10 px-4 py-3 text-sm">
          <Icon name="sparkle" size={18} className="text-brand" />
          <span>
            <b>Already booked</b>, here are your tickets. Your first attempt went through, so
            nothing was charged twice.
          </span>
        </div>
      )}

      {/* The printer slot */}
      <div className="relative mx-auto h-3 w-[92%] rounded-full bg-[#020305] shadow-[inset_0_2px_6px_rgb(0_0_0/0.9),0_1px_0_var(--line)]" />
      <div className="relative mx-auto -mt-1.5 w-[88%] overflow-hidden pt-1.5 pb-10">
        <motion.div
          initial={reduced ? { opacity: 0 } : { y: '-104%' }}
          animate={
            reduced ? { opacity: 1 } : { y: ['-104%', '-72%', '-70%', '-38%', '-36%', '0%'] }
          }
          transition={
            reduced
              ? { duration: dur.base }
              : { duration: 1.3, times: [0, 0.25, 0.35, 0.6, 0.7, 1], ease: 'easeOut' }
          }
        >
          {first && <TicketCard ticket={first} size="lg" shake />}
        </motion.div>
      </div>

      <Reveal delay={reduced ? 0 : 1.2} className="text-center">
        <p className="text-ink-dim">
          {booking.tickets.length} ticket{booking.tickets.length === 1 ? '' : 's'} ·{' '}
          <span className="mono text-ink">{booking.ref}</span> · paid{' '}
          <span className="mono text-ink">{formatPrice(booking.total)}</span>
        </p>
        {rest.length > 0 && (
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {rest.map((t) => (
              <TierChip key={t.id} tier={t.tierKey} label={t.seatLabel ?? 'Standing'} />
            ))}
            <Badge>+{rest.length} more in your wallet</Badge>
          </div>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button size="lg" onClick={() => navigate('/me/tickets')}>
            Open my tickets <Icon name="ticket" size={18} />
          </Button>
          <Button size="lg" variant="outline" onClick={() => navigate('/me/bookings')}>
            Booking history
          </Button>
        </div>
        <p className="mt-4 text-xs text-ink-dim">
          Issued to {booking.attendee.fullName}.{' '}
          <Link to={`/events/${booking.eventId}`} className="underline-offset-2 hover:underline">
            Event details
          </Link>
        </p>
      </Reveal>
    </motion.div>
  )
}
