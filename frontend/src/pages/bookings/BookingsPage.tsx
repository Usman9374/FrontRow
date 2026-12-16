// /me/bookings — booking history with status chips and cancel (with a confirm).
// Cancelling calls sp_cancel_booking: tickets are voided and the seats go back on the map.

import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useCancelBooking, useMyBookings } from '@/api/booking'
import type { ApiError } from '@/api/client'
import { REFUND_LABEL, type Booking } from '@/api/schemas'
import { useInbox } from '@/api/studio'
import { Icon } from '@/components/Icon'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { Dialog } from '@/components/Dialog'
import { Poster } from '@/components/EventCard'
import { Container, PageHeader } from '@/components/PageHeader'
import { EmptyState, ErrorState } from '@/components/States'
import { TierChip } from '@/components/TierChip'
import { toast } from '@/components/toasts'
import { WalletNav } from '@/features/tickets/WalletNav'
import { formatDate, formatPrice, formatTime } from '@/lib/format'
import { Stagger, StaggerItem } from '@/motion/primitives'

function statusOf(b: Booking): { label: string; tone: 'ok' | 'err' | 'neutral' | 'warn' } {
  if (b.event.status === 'CANCELLED') return { label: 'Event cancelled · refunded', tone: 'err' }
  if (b.status === 'REFUNDED') return { label: 'Refunded by organizer', tone: 'err' }
  if (b.status === 'CANCELLED') return { label: 'Cancelled · refunded', tone: 'err' }
  if (b.refundedAmount) return { label: 'Part refunded', tone: 'warn' }
  if (new Date(b.event.startsAt).getTime() <= Date.now())
    return { label: 'Attended', tone: 'neutral' }
  return { label: 'Confirmed', tone: 'ok' }
}

export function BookingsPage() {
  const bookings = useMyBookings()
  const navigate = useNavigate()
  const cancel = useCancelBooking()
  const [confirm, setConfirm] = useState<Booking | null>(null)
  const inbox = useInbox()

  const doCancel = async () => {
    if (!confirm) return
    try {
      const b = await cancel.mutateAsync(confirm.id)
      toast.ok('Booking cancelled', `${b.ref}: the seats are back on sale.`)
      setConfirm(null)
    } catch (e) {
      toast.err('Could not cancel', (e as ApiError).message)
    }
  }

  return (
    <Container className="pb-24">
      <PageHeader eyebrow="Wallet" title="Booking history" actions={<WalletNav />} />

      {inbox.data && inbox.data.items.length > 0 && (
        <section className="mb-8 rounded-[var(--radius-card)] border border-line bg-surface p-5">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <Icon name="bell" size={18} /> Messages from organizers
          </h2>
          <ul className="space-y-3">
            {inbox.data.items.slice(0, 5).map((a) => (
              <li key={a.id} className="rounded-2xl bg-surface-2 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold">{a.title}</p>
                  <span className="text-xs text-ink-dim">
                    {a.fromName} · {a.eventTitle} · {formatDate(a.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-sm whitespace-pre-line text-ink-dim">{a.body}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {bookings.isError ? (
        <ErrorState
          title="Couldn't load your bookings"
          body={(bookings.error as Error).message}
          action={<Button onClick={() => bookings.refetch()}>Try again</Button>}
        />
      ) : bookings.isPending ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </div>
      ) : bookings.data.items.length === 0 ? (
        <EmptyState
          icon="ticket"
          title="No bookings yet"
          body="Every order you place shows up here, with its status and receipt."
          action={<Button onClick={() => navigate('/events')}>Find an event</Button>}
        />
      ) : (
        <Stagger as="ul" className="space-y-4">
          {bookings.data.items.map((b, i) => {
            const s = statusOf(b)
            return (
              <StaggerItem as="li" key={b.id} index={i}>
                <article className="grid overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface sm:grid-cols-[140px_minmax(0,1fr)]">
                  <div className="h-24 sm:h-full">
                    <Poster
                      hue={b.event.posterHue}
                      image={b.event.posterUrl}
                      category={b.event.category}
                    />
                  </div>
                  <div className="p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={s.tone} dot>
                            {s.label}
                          </Badge>
                          <span className="mono text-xs text-ink-dim">{b.ref}</span>
                        </div>
                        <h2 className="mt-2 truncate text-xl font-semibold" title={b.event.title}>
                          {b.event.title}
                        </h2>
                        <p className="mono text-xs text-ink-dim">
                          {formatDate(b.event.startsAt)} · {formatTime(b.event.startsAt)} ·{' '}
                          {b.event.venueName}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="mono text-xl font-semibold">{formatPrice(b.total)}</p>
                        {b.refundedAmount ? (
                          <p className="mono text-xs text-err">
                            refunded {formatPrice(b.refundedAmount)}
                          </p>
                        ) : null}
                        {b.discount > 0 && (
                          <p className="mono text-xs text-ok">
                            {b.promoCode} −{formatPrice(b.discount)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      {b.items.map((it) => (
                        <TierChip
                          key={it.seatId ?? it.zoneId}
                          tier={it.tierKey}
                          label={it.seatLabel ?? `${it.qty} × ${it.zoneName}`}
                        />
                      ))}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                      <p className="text-xs text-ink-dim">
                        Booked {formatDate(b.createdAt)}, {formatTime(b.createdAt)}
                        {b.cancelledAt && ` · cancelled ${formatDate(b.cancelledAt)}`} · request{' '}
                        <span className="mono" title={b.clientRequestId}>
                          {b.clientRequestId.slice(0, 8)}
                        </span>
                      </p>
                      <div className="flex gap-2">
                        {b.status === 'CONFIRMED' && (
                          <Button size="sm" variant="ghost" onClick={() => navigate('/me/tickets')}>
                            Tickets
                          </Button>
                        )}
                        {b.status === 'CONFIRMED' && s.label !== 'Attended' && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!b.canCancel}
                            onClick={() => setConfirm(b)}
                          >
                            Cancel booking
                          </Button>
                        )}
                      </div>
                    </div>
                    {b.refundReason && b.status !== 'CANCELLED' && (
                      <p className="mt-2 text-xs text-ink-dim">
                        Organizer’s note: {b.refundReason}
                      </p>
                    )}
                    {b.refundPolicy && b.status === 'CONFIRMED' && (
                      <p className="mt-2 text-right text-xs text-ink-dim">
                        {REFUND_LABEL[b.refundPolicy]}
                      </p>
                    )}
                    {b.status === 'CONFIRMED' && !b.canCancel && b.cancelBlockedReason && (
                      <p className="mt-2 text-right text-xs text-ink-dim">
                        {b.cancelBlockedReason}
                      </p>
                    )}
                  </div>
                </article>
              </StaggerItem>
            )
          })}
        </Stagger>
      )}

      <Dialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Cancel this booking?"
        description={
          confirm
            ? `${confirm.ref} · ${confirm.tickets.length} ticket${confirm.tickets.length === 1 ? '' : 's'} for ${confirm.event.title}. The tickets stop working and the seats go back on sale. This can’t be undone.`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Keep it
            </Button>
            <Button variant="danger" loading={cancel.isPending} onClick={doCancel}>
              Cancel booking
            </Button>
          </>
        }
      >
        {confirm && (
          <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm">
            Refund of{' '}
            <span className="mono font-semibold">
              {formatPrice(confirm.total - (confirm.refundedAmount ?? 0))}
            </span>{' '}
            to the original payment method (simulated).
          </p>
        )}
      </Dialog>
    </Container>
  )
}
