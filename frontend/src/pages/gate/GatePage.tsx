// /gate and /gate/:eventId — staff pick an event, then scan QR codes with the camera or
// type a ticket code. Each result gets the full-screen sweep and lands in "Recent scans".

import { useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError } from '@/api/client'
import { useGateEvents, useRecentScans, useScan } from '@/api/gate'
import type { ScanResponse, ScanRow } from '@/api/schemas'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { Poster } from '@/components/EventCard'
import { Icon } from '@/components/Icon'
import { Input } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { EmptyState, ErrorState } from '@/components/States'
import { TIERS } from '@/components/tiers'
import { toast } from '@/components/toasts'
import { ScanSweep } from '@/features/gate/ScanSweep'
import { useQrScanner } from '@/features/gate/useQrScanner'
import { cn } from '@/lib/cn'
import { formatDate, formatTime } from '@/lib/format'
import { Stagger, StaggerItem } from '@/motion/primitives'

export function GatePage() {
  const eventId = useParams().eventId
  return eventId ? <Scanner eventId={Number(eventId)} /> : <EventPicker />
}

function EventPicker() {
  const events = useGateEvents()
  const navigate = useNavigate()
  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow="Gate"
        title="Scan tickets"
        body="Pick the event you are working, then scan QR codes or type a ticket code."
      />
      {events.isError ? (
        <ErrorState body={events.error.message} />
      ) : !events.data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : events.data.items.length === 0 ? (
        <EmptyState
          icon="calendar"
          title="No events to scan"
          body="Published events show up here."
        />
      ) : (
        <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {events.data.items.map((e, i) => (
            <StaggerItem key={e.id} index={i}>
              <button
                type="button"
                onClick={() => navigate(`/gate/${e.id}`)}
                className="group flex w-full items-center gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-3 text-left transition-colors hover:border-ink-dim"
              >
                <div className="size-20 shrink-0 overflow-hidden rounded-xl">
                  <Poster hue={e.posterHue} category={e.category} image={e.posterUrl} compact />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-semibold group-hover:text-brand">{e.title}</p>
                  <p className="truncate text-sm text-ink-dim">
                    {formatDate(e.startsAt)} · {formatTime(e.startsAt)}
                  </p>
                  <p className="truncate text-xs text-ink-dim">{e.venueName}</p>
                  {e.tickets > 0 && (
                    <p className="mono mt-1 text-xs text-ink-dim">
                      {e.checkedIn}/{e.tickets} app tickets in
                    </p>
                  )}
                </div>
              </button>
            </StaggerItem>
          ))}
        </Stagger>
      )}
    </Container>
  )
}

const RESULT_TONE = { ACCEPTED: 'ok', DUPLICATE: 'warn', REJECTED: 'err' } as const

function Scanner({ eventId }: { eventId: number }) {
  const events = useGateEvents()
  const event = events.data?.items.find((e) => e.id === eventId)
  const scans = useRecentScans(eventId)
  const scan = useScan(eventId)
  const [code, setCode] = useState('')
  const [shown, setShown] = useState<(ScanResponse & { key: number }) | null>(null)

  const send = useCallback(
    (raw: string): boolean => {
      const value = raw.trim()
      if (!value) return true
      if (scan.isPending) return false // busy: the camera tries this code again shortly
      scan.mutate(value, {
        onSuccess: (r) => setShown({ ...r, key: Date.now() }),
        onError: (e) =>
          toast.err(
            'Scan failed',
            e instanceof ApiError ? e.message : 'Check the connection and try again.',
          ),
      })
      return true
    },
    [scan],
  )
  const cam = useQrScanner(send)
  const dismiss = useCallback(() => setShown(null), [])

  if (events.isError)
    return (
      <Container className="py-16">
        <ErrorState
          title="Couldn’t load the event"
          body={(events.error as Error).message}
          action={<Button onClick={() => void events.refetch()}>Try again</Button>}
        />
      </Container>
    )

  if (events.data && !event)
    return (
      <Container className="py-16">
        <ErrorState
          title="This event can’t be scanned"
          body="It isn’t on sale or doesn’t exist."
          action={
            <Link to="/gate" className="text-brand underline">
              Pick another event
            </Link>
          }
        />
      </Container>
    )

  const accepted = scans.data?.items.filter((s) => s.result === 'ACCEPTED').length ?? 0

  return (
    <Container className="pb-16">
      <PageHeader
        eyebrow={
          <Link to="/gate" className="hover:underline">
            ← Change event
          </Link>
        }
        title={event ? event.title : <Skeleton className="h-12 w-80" />}
        body={
          event
            ? `${formatDate(event.startsAt)} · ${formatTime(event.startsAt)} · ${event.venueName}`
            : undefined
        }
        actions={
          event && (
            <Badge tone="ok" dot>
              {event.checkedIn} of {event.tickets} app tickets in
            </Badge>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="space-y-4">
          <div className="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface sm:aspect-video">
            <video
              ref={cam.videoRef}
              muted
              playsInline
              className={cn('h-full w-full object-cover', cam.state !== 'on' && 'hidden')}
            />
            {cam.state === 'on' ? (
              <>
                {/* Aim frame */}
                <div className="pointer-events-none absolute inset-0 grid place-items-center">
                  <div className="relative size-56 rounded-3xl border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]">
                    <div className="absolute inset-x-4 top-1/2 h-0.5 animate-pulse bg-brand" />
                  </div>
                </div>
                <div className="absolute top-3 left-3 flex gap-2">
                  <Badge tone="ok" dot>
                    Camera on
                  </Badge>
                  {cam.engine && (
                    <Badge>{cam.engine === 'native' ? 'BarcodeDetector' : 'jsQR'}</Badge>
                  )}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="absolute top-3 right-3"
                  onClick={cam.stop}
                >
                  Stop camera
                </Button>
              </>
            ) : (
              <div className="grid h-full place-items-center p-6 text-center">
                <div className="max-w-sm space-y-3">
                  <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-surface-2 text-ink-dim">
                    <Icon name="camera" size={26} />
                  </span>
                  <p className="font-medium">
                    {cam.state === 'denied'
                      ? 'Camera access was blocked'
                      : cam.state === 'unavailable'
                        ? 'No camera available'
                        : 'Scan QR codes with the camera'}
                  </p>
                  <p className="text-sm text-ink-dim">
                    {cam.state === 'denied'
                      ? 'Allow the camera in the browser’s site settings, or type codes below.'
                      : cam.state === 'unavailable'
                        ? 'Type the ticket code below instead.'
                        : 'Hold the ticket’s QR inside the frame. It scans by itself.'}
                  </p>
                  {(cam.state === 'off' || cam.state === 'starting' || cam.state === 'denied') && (
                    <Button loading={cam.state === 'starting'} onClick={() => void cam.start()}>
                      <Icon name="camera" size={16} /> Start camera
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          <form
            className="flex items-end gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-4"
            onSubmit={(e) => {
              e.preventDefault()
              // Keep what was typed if it couldn't be sent yet.
              if (send(code)) setCode('')
            }}
          >
            <Input
              className="mono uppercase"
              label="Ticket code"
              placeholder="FR-ABCD-12"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              leading={<Icon name="keyboard" size={16} />}
              hint="Or paste the QR text. Enter scans it."
            />
            <Button
              type="submit"
              loading={scan.isPending}
              disabled={!code.trim()}
              className="mb-[22px]"
            >
              Check in
            </Button>
          </form>
        </section>

        <aside className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
          <header className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent scans</h2>
            <span className="mono text-xs text-ink-dim">
              {accepted} accepted in the last {scans.data?.items.length ?? 0}
            </span>
          </header>
          {scans.isError && !scans.data ? (
            <div className="py-8 text-center text-sm text-ink-dim">
              <p>Couldn’t load recent scans.</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => void scans.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : !scans.data ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          ) : scans.data.items.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-dim">No scans yet for this event.</p>
          ) : (
            <ul className="divide-y divide-line">
              {scans.data.items.map((s) => (
                <ScanItem key={s.id} s={s} />
              ))}
            </ul>
          )}
        </aside>
      </div>

      <ScanSweep scan={shown} onDone={dismiss} />
    </Container>
  )
}

function ScanItem({ s }: { s: ScanRow }) {
  return (
    <li className="flex items-start gap-3 py-3">
      <span
        className={cn(
          'mt-0.5 grid size-8 shrink-0 place-items-center rounded-full',
          s.result === 'ACCEPTED' && 'bg-ok/15 text-ok',
          s.result === 'DUPLICATE' && 'bg-warn/15 text-warn',
          s.result === 'REJECTED' && 'bg-err/15 text-err',
        )}
      >
        <Icon
          name={s.result === 'ACCEPTED' ? 'check' : s.result === 'DUPLICATE' ? 'alert' : 'x'}
          size={16}
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="mono truncate text-sm">{s.ticketCode}</p>
          <span className="shrink-0 text-xs text-ink-dim">{formatTime(s.scannedAt)}</span>
        </div>
        <p className="truncate text-xs text-ink-dim">
          {s.holderName ? `${s.holderName} · ${s.seat}` : s.reason}
        </p>
        <div className="mt-1 flex items-center gap-2">
          <Badge tone={RESULT_TONE[s.result]}>{s.result.toLowerCase()}</Badge>
          {s.tierKey && (
            <span className="size-2 rounded-full" style={{ background: TIERS[s.tierKey].color }} />
          )}
        </div>
      </div>
    </li>
  )
}
