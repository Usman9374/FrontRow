// /studio/events/new and /studio/events/:id/edit — the event wizard. Seven steps (basics,
// schedule, venue, tickets, details & policies, media, review) over one form, validated with
// the same zod schema as the server (EventFormBody). Saving checks every step: an error
// jumps to the step it belongs to. Dates are local datetime-local strings and prices are
// rupees in the form; they become ISO strings and paisa when sent.

import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  Controller,
  useFieldArray,
  useForm,
  useWatch,
  type FieldErrors,
  type Path,
} from 'react-hook-form'
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError } from '@/api/client'
import {
  AGE_LABEL,
  AgeLimit,
  Category,
  emptyDetails,
  emptyVenueInfo,
  EVENT_TYPE_LABEL,
  EventFormBody,
  EventType,
  FACILITY_LABEL,
  LANGUAGES,
  POSTER_MAX_CHARS,
  REFUND_LABEL,
  RefundPolicy,
  type EventDetails,
  type StudioEvent,
  type VenueKind,
} from '@/api/schemas'
import {
  studioApi,
  useSaveEvent,
  useStudioEvent,
  useStudioVenues,
  useVenueLayout,
} from '@/api/studio'
import { Badge, Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { CATEGORY } from '@/components/categories'
import { Dialog } from '@/components/Dialog'
import { Poster } from '@/components/EventCard'
import { Icon } from '@/components/Icon'
import { FieldError, Input, Label } from '@/components/Input'
import { Container, PageHeader } from '@/components/PageHeader'
import { Select } from '@/components/Select'
import { ErrorState } from '@/components/States'
import { Tabs } from '@/components/Tabs'
import { TIER_ORDER, TIERS, type TierKey } from '@/components/tiers'
import { toast } from '@/components/toasts'
import { MAX_PER_ORDER } from '@/features/booking/rules'
import { StatusBadge } from '@/features/studio/StatusBadge'
import { DEFAULT_PARAMS, generateLayout, layoutStats } from '@/features/venue/generators'
import { ParamControl } from '@/features/venue/params/ParamControl'
import { clampParams, VENUE_FIELDS } from '@/features/venue/params/fields'
import { VenuePreview } from '@/features/venue/VenuePreview'
import { useQueryClient } from '@tanstack/react-query'
import { cn } from '@/lib/cn'
import { formatDate, formatPrice, formatTime } from '@/lib/format'
import { VenueInfoFields } from './OrganizerPages'

type FormValues = EventFormBody

/** The form edits prices in rupees (the API takes paisa), so it caps them in rupees too. */
const MAX_PRICE_RS = 1_000_000
const FormSchema = EventFormBody.superRefine((v, ctx) => {
  v.tiers.forEach((t, i) => {
    if (t.price > MAX_PRICE_RS)
      ctx.addIssue({
        code: 'custom',
        path: ['tiers', i, 'price'],
        message: `Keep it at Rs ${MAX_PRICE_RS.toLocaleString('en-PK')} or less.`,
      })
  })
})

const KINDS: VenueKind[] = ['stadium', 'arena', 'theatre', 'ground', 'hall']
const KIND_BLURB: Record<VenueKind, string> = {
  stadium: 'Cricket or football ground with stands all round',
  arena: 'Indoor bowl with a stage and a standing floor',
  theatre: 'Stalls, mezzanine and balcony facing a stage',
  ground: 'Open-air lawn: standing areas and a VIP enclosure',
  hall: 'Auditorium or conference hall with rows of seats',
}

/** Suggested starting prices in rupees; organizers change them. */
const SUGGESTED_PRICE: Record<TierKey, number> = {
  vip: 10000,
  premium: 5000,
  enclosure: 3000,
  standard: 1500,
  general: 800,
  ga: 2000,
}

const STEPS = [
  { key: 'basics', label: 'Basics', icon: 'sparkle' },
  { key: 'schedule', label: 'Schedule', icon: 'calendar' },
  { key: 'venue', label: 'Venue', icon: 'stadium' },
  { key: 'tickets', label: 'Tickets', icon: 'ticket' },
  { key: 'details', label: 'Details & policies', icon: 'list' },
  { key: 'media', label: 'Photos', icon: 'camera' },
  { key: 'review', label: 'Review', icon: 'check' },
] as const
type StepKey = (typeof STEPS)[number]['key']

/** Which step a field lives on, so a save error can jump there. */
function stepOf(path: string): StepKey {
  if (/^(startsAt|endsAt|saleStart|saleEnd)|^details\.(doorsAt|sessions|earlyBird)/.test(path))
    return 'schedule'
  if (/^venue|^details\.onlineUrl/.test(path)) return 'venue'
  if (/^(tiers|maxPerOrder)|^details\.(refundPolicy|feeMode)/.test(path)) return 'tickets'
  if (/^(posterUrl|posterHue)|^details\.(gallery|videoUrl)/.test(path)) return 'media'
  if (
    /^details\.(faqs|dressCode|allowed|prohibited|parking|accessibility|contact|sponsors|terms)/.test(
      path,
    )
  )
    return 'details'
  return 'basics'
}

/** The first error's dotted path, in step order. */
function firstErrorPath(errors: FieldErrors<FormValues>): string | null {
  const walk = (o: unknown, prefix: string): string | null => {
    if (!o || typeof o !== 'object') return null
    const rec = o as Record<string, unknown>
    if (typeof rec.message === 'string' && prefix) return prefix
    for (const [k, v] of Object.entries(rec)) {
      if (k === 'ref' || k === 'type' || k === 'message') continue
      const hit = walk(v, prefix ? `${prefix}.${k}` : k)
      if (hit) return hit
    }
    return null
  }
  const found = walk(errors, '')
  return found?.replace(/\.root$/, '') ?? null
}

/** ISO → the value a datetime-local input wants, in local time. */
function toLocalInput(d: Date | string) {
  const x = typeof d === 'string' ? new Date(d) : d
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`
}
const iso = (s: string) => new Date(s).toISOString()

function blankForm(customVenue: boolean): FormValues {
  const start = new Date()
  start.setDate(start.getDate() + 30)
  start.setHours(19, 0, 0, 0)
  const now = new Date()
  now.setMinutes(0, 0, 0)
  return {
    title: '',
    subtitle: '',
    description: '',
    category: 'concert',
    startsAt: toLocalInput(start),
    endsAt: toLocalInput(new Date(start.getTime() + 3 * 3_600_000)),
    saleStart: toLocalInput(now),
    saleEnd: toLocalInput(new Date(start.getTime() - 3_600_000)),
    maxPerOrder: MAX_PER_ORDER,
    posterHue: Math.floor(Math.random() * 360),
    posterUrl: null,
    venue: customVenue ? customVenueValue('stadium') : { mode: 'existing', venueId: 0 },
    tiers: [],
    details: { ...emptyDetails(), doorsAt: toLocalInput(new Date(start.getTime() - 3_600_000)) },
  }
}

function customVenueValue(kind: VenueKind): FormValues['venue'] {
  return {
    mode: 'custom',
    kind,
    name: '',
    city: '',
    params: structuredClone(DEFAULT_PARAMS[kind]) as unknown as Record<string, unknown>,
    info: emptyVenueInfo(),
  }
}

function fromEvent(e: StudioEvent): FormValues {
  const d: EventDetails = e.details ?? emptyDetails()
  return {
    title: e.title,
    subtitle: e.subtitle,
    description: e.description,
    category: e.category,
    startsAt: toLocalInput(e.startsAt),
    endsAt: toLocalInput(e.endsAt),
    saleStart: toLocalInput(e.saleStart),
    saleEnd: toLocalInput(e.saleEnd),
    maxPerOrder: e.maxPerOrder,
    posterHue: e.posterHue,
    posterUrl: e.posterUrl?.startsWith('data:') ? e.posterUrl : null,
    venue: { mode: 'existing', venueId: e.venueId },
    tiers: e.tiers.map((t) => ({
      tierKey: t.tierKey,
      name: t.name,
      price: Math.round(t.price / 100),
      cap: t.cap ?? null,
      perks: t.perks ?? '',
      visibility: t.visibility ?? 'PUBLIC',
    })),
    details: {
      ...d,
      doorsAt: d.doorsAt ? toLocalInput(d.doorsAt) : null,
      earlyBird: d.earlyBird ? { ...d.earlyBird, endsAt: toLocalInput(d.earlyBird.endsAt) } : null,
      sessions: d.sessions.map((s) => ({
        ...s,
        startsAt: toLocalInput(s.startsAt),
        endsAt: toLocalInput(s.endsAt),
      })),
      gallery: d.gallery.filter((g) => g.startsWith('data:') || g.startsWith('/images/')),
    },
  }
}

/** What goes on the wire: ISO dates and paisa. */
function toBody(v: FormValues): EventFormBody {
  return {
    ...v,
    startsAt: iso(v.startsAt),
    endsAt: iso(v.endsAt),
    saleStart: iso(v.saleStart),
    saleEnd: iso(v.saleEnd),
    tiers: v.tiers.map((t) => ({ ...t, price: Math.round(t.price * 100) })),
    details: {
      ...v.details,
      doorsAt: v.details.doorsAt ? iso(v.details.doorsAt) : null,
      earlyBird: v.details.earlyBird
        ? { ...v.details.earlyBird, endsAt: iso(v.details.earlyBird.endsAt) }
        : null,
      sessions: v.details.sessions.map((s) => ({
        ...s,
        startsAt: iso(s.startsAt),
        endsAt: iso(s.endsAt),
      })),
    },
  }
}

function Section({
  title,
  body,
  children,
  aside,
}: {
  title: string
  body?: string
  children: ReactNode
  aside?: ReactNode
}) {
  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5 sm:p-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {body && <p className="mt-1 text-sm text-ink-dim">{body}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  )
}

function TextArea({
  label,
  error,
  rows = 3,
  hint,
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string
  error?: string
  hint?: string
}) {
  const id = rest.id ?? rest.name
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <textarea
        id={id}
        rows={rows}
        aria-invalid={Boolean(error)}
        className={cn(
          'rounded-2xl border bg-surface px-3.5 py-2.5 text-sm transition-colors outline-none placeholder:text-ink-dim/70 focus:border-brand',
          error ? 'border-err' : 'border-line',
        )}
        {...rest}
      />
      {hint && !error && <p className="text-xs text-ink-dim">{hint}</p>}
      <FieldError message={error} />
    </div>
  )
}

/** Toggle chips for a list of strings (languages). */
function Chips({
  options,
  value,
  onChange,
}: {
  options: readonly string[]
  value: string[]
  onChange: (v: string[]) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o)
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
            className={cn(
              'h-8 rounded-full border px-3 text-xs transition-colors',
              on
                ? 'border-brand bg-brand/10 text-brand'
                : 'border-line text-ink-dim hover:text-ink',
            )}
          >
            {o}
          </button>
        )
      })}
    </div>
  )
}

/** A comma-separated list edited as text (tags, sponsors). */
function ListInput({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
}: {
  label: string
  value: string[]
  onChange: (v: string[]) => void
  placeholder?: string
  hint?: string
  error?: string
}) {
  const [text, setText] = useState(value.join(', '))
  return (
    <Input
      label={label}
      placeholder={placeholder}
      hint={hint}
      error={error}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() =>
        onChange(
          text
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        )
      }
    />
  )
}

function readImage(file: File | undefined, max: number, done: (url: string) => void) {
  if (!file) return
  if (!file.type.startsWith('image/'))
    return toast.err('That isn’t an image', 'Use a JPG, PNG or WebP file.')
  if (file.size > max)
    return toast.err('Image too large', `Use an image under ${Math.round(max / 1000)} KB.`)
  const reader = new FileReader()
  reader.onload = () => {
    const url = String(reader.result)
    if (url.length > POSTER_MAX_CHARS) return toast.err('Image too large', 'Use a smaller image.')
    done(url)
  }
  reader.readAsDataURL(file)
}

export function EventFormPage() {
  const params = useParams()
  const id = params.id ? Number(params.id) : null
  const existing = useStudioEvent(id)

  if (id !== null && existing.isError)
    return (
      <Container className="py-16">
        <ErrorState title="Couldn’t open this event" body={existing.error.message} />
      </Container>
    )
  // Wait for a fresh copy: a cached one may be from before the last save.
  if (id !== null && (!existing.data || !existing.isFetchedAfterMount))
    return (
      <Container className="space-y-4 py-10">
        <Skeleton className="h-14 w-96" />
        <Skeleton className="h-72" />
        <Skeleton className="h-72" />
      </Container>
    )
  return <EventForm key={id ?? 'new'} event={existing.data ?? null} />
}

function EventForm({ event }: { event: StudioEvent | null }) {
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const qc = useQueryClient()
  const save = useSaveEvent(event?.id ?? null)
  const venues = useStudioVenues()
  const [submitting, setSubmitting] = useState(false)
  const [action, setAction] = useState<'stay' | 'submit'>('stay')
  const [step, setStep] = useState<StepKey>(search.get('venue') === 'new' ? 'venue' : 'basics')
  const locked = event?.venueLocked ?? false

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    getValues,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: event ? fromEvent(event) : blankForm(search.get('venue') === 'new'),
    mode: 'onTouched',
  })

  const lineup = useFieldArray({ control, name: 'details.lineup' })
  const sessions = useFieldArray({ control, name: 'details.sessions' })
  const faqs = useFieldArray({ control, name: 'details.faqs' })

  const all = useWatch({ control })
  const venue = useWatch({ control, name: 'venue' })
  const tiers = useWatch({ control, name: 'tiers' })
  const details = useWatch({ control, name: 'details' })
  const hue = all.posterHue ?? 0
  const posterUrl = all.posterUrl ?? null
  const category = all.category ?? 'concert'
  const title = all.title ?? ''

  // Pick the first venue once the list arrives, for a new event.
  useEffect(() => {
    const first = venues.data?.items[0]
    if (!event && first && venue.mode === 'existing' && venue.venueId === 0)
      setValue('venue', { mode: 'existing', venueId: first.id }, { shouldDirty: false })
  }, [event, venues.data, venue, setValue])

  // The layout to preview: generated here for a custom venue, fetched for an existing one.
  const customParams = venue.mode === 'custom' ? venue.params : null
  const customKind = venue.mode === 'custom' ? venue.kind : null
  const customLayout = useMemo(() => {
    if (!customKind) return null
    try {
      return generateLayout(customKind, clampParams(customKind, customParams), {
        id: 'preview',
        name: 'Preview',
      })
    } catch {
      return null
    }
  }, [customKind, customParams])
  const fetched = useVenueLayout(venue.mode === 'existing' ? venue.venueId : null)
  const layout = customLayout ?? (venue.mode === 'existing' ? fetched.data : null) ?? null
  const stats = layout ? layoutStats(layout) : null
  const tierCapacity = useMemo(() => {
    const m = new Map<TierKey, number>()
    for (const z of layout?.zones ?? []) m.set(z.tier, (m.get(z.tier) ?? 0) + z.capacity)
    return m
  }, [layout])
  const savedVenue =
    venue.mode === 'existing' ? venues.data?.items.find((v) => v.id === venue.venueId) : null

  // Tier rows follow the venue: one per tier the layout uses. Names and prices are kept.
  const tierKeys = useMemo(() => {
    if (!layout) return null
    const keys = new Set(layout.zones.map((z) => z.tier))
    return TIER_ORDER.filter((k) => keys.has(k))
  }, [layout])
  useEffect(() => {
    if (!tierKeys || locked) return
    const cur = getValues('tiers')
    const same = cur.length === tierKeys.length && cur.every((t, i) => t.tierKey === tierKeys[i])
    if (same) return
    setValue(
      'tiers',
      tierKeys.map(
        (k) =>
          cur.find((t) => t.tierKey === k) ?? {
            tierKey: k,
            name: TIERS[k].label,
            price: SUGGESTED_PRICE[k],
            cap: null,
            perks: '',
            visibility: 'PUBLIC' as const,
          },
      ),
      { shouldDirty: cur.length > 0 },
    )
  }, [tierKeys, locked, getValues, setValue])

  // Leaving with unsaved changes asks first.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && !submitting && currentLocation.pathname !== nextLocation.pathname,
  )

  const jumpToError = (path: string, message?: string) => {
    setStep(stepOf(path))
    toast.err('Check the form', message ?? 'Some fields need attention.')
  }

  const run = (then: 'stay' | 'submit') =>
    handleSubmit(
      async (values) => {
        // Cross-check what the schema can't see: tier caps against the venue.
        for (const [i, t] of values.tiers.entries()) {
          const cap = tierCapacity.get(t.tierKey) ?? 0
          if (t.cap && t.cap > cap) {
            setError(`tiers.${i}.cap`, {
              message: `This tier has ${cap.toLocaleString('en-PK')} places.`,
            })
            return jumpToError('tiers')
          }
        }
        setSubmitting(true)
        let saved: StudioEvent | null = null
        try {
          saved = await save.mutateAsync(toBody(values))
          if (then === 'submit' && saved.status === 'DRAFT') {
            await studioApi.submit(saved.id)
            void qc.invalidateQueries({ queryKey: ['studio'] })
            void qc.invalidateQueries({ queryKey: ['admin'] })
            toast.ok(
              'Sent for approval',
              'An admin will review it. You’ll see the status in My events.',
            )
          } else toast.ok(event ? 'Changes saved' : 'Draft saved', saved.title)
          reset(values)
          navigate(event ? `/studio/events/${saved.id}` : '/studio/events', { replace: !event })
        } catch (e) {
          if (saved && !event) {
            // The draft was created but sending it for approval failed. Carry on from the
            // saved draft, so trying again updates it instead of creating a second one.
            reset(values)
            toast.err(
              'Draft saved, but not sent for approval',
              e instanceof ApiError ? e.message : 'Try “Save & submit” again.',
            )
            navigate(`/studio/events/${saved.id}/edit`, { replace: true })
            return
          }
          if (e instanceof ApiError && e.field) {
            const field =
              e.field.startsWith('venue') && venue.mode === 'existing' ? 'venue.venueId' : e.field
            setError(field as Path<FormValues>, { type: 'server', message: e.message })
            jumpToError(field, e.message)
          } else
            toast.err(
              'Couldn’t save',
              e instanceof ApiError ? e.message : 'Something went wrong. Try again.',
            )
          setSubmitting(false)
        }
      },
      (errs) => {
        const path = firstErrorPath(errs)
        if (path) jumpToError(path)
      },
    )

  const venueOptions = (venues.data?.items ?? []).map((v) => ({
    value: String(v.id),
    label: `${v.name} · ${v.city} (${v.capacity.toLocaleString('en-PK')})`,
  }))
  const customValues = (venue.mode === 'custom' ? venue.params : {}) as Record<string, unknown>
  const tierError = errors.tiers?.message ?? errors.tiers?.root?.message
  const venueErrors = errors.venue as
    | {
        message?: string
        venueId?: { message?: string }
        name?: { message?: string }
        city?: { message?: string }
        info?: Record<string, { message?: string }>
      }
    | undefined
  const venueError = venueErrors?.message ?? venueErrors?.venueId?.message
  const de = errors.details

  const stepIndex = STEPS.findIndex((s) => s.key === step)
  const stepErrors = useMemo(() => {
    const set = new Set<StepKey>()
    const walk = (o: unknown, prefix: string) => {
      if (!o || typeof o !== 'object') return
      const rec = o as Record<string, unknown>
      if (typeof rec.message === 'string' && prefix) set.add(stepOf(prefix))
      for (const [k, v] of Object.entries(rec))
        if (k !== 'ref' && k !== 'type' && k !== 'message') walk(v, prefix ? `${prefix}.${k}` : k)
    }
    walk(errors, '')
    return set
  }, [errors])

  // ── Review checklist ──
  const checklist = [
    { ok: title.trim().length >= 3, label: 'Title', step: 'basics' as StepKey },
    {
      ok: (all.description ?? '').trim().length >= 20,
      label: 'Description',
      step: 'basics' as StepKey,
    },
    {
      ok: (details.lineup?.length ?? 0) > 0,
      label: 'Lineup or teams',
      step: 'basics' as StepKey,
      soft: true,
    },
    {
      ok: Boolean(details.doorsAt),
      label: 'Gate opening time',
      step: 'schedule' as StepKey,
      soft: true,
    },
    { ok: Boolean(layout), label: 'Venue and seat map', step: 'venue' as StepKey },
    {
      ok: tiers.length > 0 && tiers.every((t) => t.price > 0),
      label: 'Ticket prices',
      step: 'tickets' as StepKey,
    },
    { ok: (details.faqs?.length ?? 0) > 0, label: 'FAQs', step: 'details' as StepKey, soft: true },
    {
      ok: Boolean(details.contactEmail || details.contactPhone),
      label: 'Contact for attendees',
      step: 'details' as StepKey,
      soft: true,
    },
    {
      ok: Boolean(posterUrl) || (details.gallery?.length ?? 0) > 0,
      label: 'Poster or photos',
      step: 'media' as StepKey,
      soft: true,
    },
  ]

  return (
    <Container className="pb-32">
      <PageHeader
        eyebrow={
          <Link
            to={event ? `/studio/events/${event.id}` : '/studio/events'}
            className="hover:underline"
          >
            ← {event ? 'Back to event' : 'My events'}
          </Link>
        }
        title={event ? 'Edit event' : 'New event'}
        actions={event && <StatusBadge event={event} />}
      />

      {event?.rejectReason && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-err/30 bg-err/8 p-4 text-sm">
          <Icon name="alert" size={18} className="mt-0.5 shrink-0 text-err" />
          <div>
            <p className="font-medium">An admin asked for changes</p>
            <p className="text-ink-dim">{event.rejectReason}</p>
          </div>
        </div>
      )}
      {locked && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-line bg-surface-2 p-4 text-sm">
          <Icon name="lock" size={18} className="mt-0.5 shrink-0" />
          This event is on sale: the venue and tiers are fixed, but details, dates, prices and caps
          can change.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[210px_minmax(0,1fr)_300px]">
        {/* Step rail */}
        <nav aria-label="Steps" className="lg:sticky lg:top-24 lg:self-start">
          <ol className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1 lg:flex-col">
            {STEPS.map((s, i) => (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => setStep(s.key)}
                  aria-current={step === s.key ? 'step' : undefined}
                  className={cn(
                    'flex h-10 w-full shrink-0 items-center gap-2.5 rounded-xl px-3 text-left text-sm whitespace-nowrap transition-colors',
                    step === s.key
                      ? 'bg-surface-2 text-ink shadow-1'
                      : 'text-ink-dim hover:text-ink',
                  )}
                >
                  <span
                    className={cn(
                      'mono grid size-6 place-items-center rounded-full text-[11px] font-semibold',
                      stepErrors.has(s.key)
                        ? 'bg-err text-white'
                        : i < stepIndex
                          ? 'bg-deep text-deep-ink'
                          : step === s.key
                            ? 'bg-brand text-brand-ink'
                            : 'bg-surface-3',
                    )}
                  >
                    {stepErrors.has(s.key) ? '!' : i + 1}
                  </span>
                  {s.label}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <form
          id="event-form"
          noValidate
          onSubmit={(e) => {
            setAction('stay')
            void run('stay')(e)
          }}
          className="min-w-0 space-y-6"
        >
          {/* ── 1. Basics ── */}
          {step === 'basics' && (
            <>
              <Section title="What is it?" body="What people see on the event page and in search.">
                <div className="grid gap-4">
                  <Input
                    label="Title"
                    placeholder="Lahore Qalandars vs Karachi Kings"
                    error={errors.title?.message}
                    {...register('title')}
                  />
                  <Input
                    label="Subtitle"
                    placeholder="PSL Eliminator under lights"
                    error={errors.subtitle?.message}
                    {...register('subtitle')}
                  />
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Controller
                      control={control}
                      name="details.eventType"
                      render={({ field }) => (
                        <Select
                          label="Type of event"
                          value={field.value}
                          onValueChange={(v) => field.onChange(EventType.parse(v))}
                          options={EventType.options.map((t) => ({
                            value: t,
                            label: EVENT_TYPE_LABEL[t],
                          }))}
                        />
                      )}
                    />
                    <Controller
                      control={control}
                      name="category"
                      render={({ field }) => (
                        <Select
                          label="Category (for search)"
                          value={field.value}
                          onValueChange={(v) => field.onChange(Category.parse(v))}
                          options={Category.options.map((c) => ({
                            value: c,
                            label: CATEGORY[c].label,
                          }))}
                        />
                      )}
                    />
                    <Controller
                      control={control}
                      name="details.ageLimit"
                      render={({ field }) => (
                        <Select
                          label="Age limit"
                          value={field.value}
                          onValueChange={(v) => field.onChange(AgeLimit.parse(v))}
                          options={AgeLimit.options.map((a) => ({ value: a, label: AGE_LABEL[a] }))}
                        />
                      )}
                    />
                  </div>
                  <div>
                    <p className="mb-2 text-sm font-medium">Languages</p>
                    <Controller
                      control={control}
                      name="details.languages"
                      render={({ field }) => (
                        <Chips options={LANGUAGES} value={field.value} onChange={field.onChange} />
                      )}
                    />
                    <FieldError message={de?.languages?.message} />
                  </div>
                  <Controller
                    control={control}
                    name="details.tags"
                    render={({ field }) => (
                      <ListInput
                        label="Tags"
                        placeholder="psl, final, family"
                        hint="Comma separated, up to 8. Helps people find it."
                        value={field.value}
                        onChange={field.onChange}
                        error={de?.tags?.message}
                      />
                    )}
                  />
                  <TextArea
                    label="Description"
                    rows={6}
                    placeholder="Line-up, timings, what to bring…"
                    error={errors.description?.message}
                    {...register('description')}
                  />
                </div>
              </Section>

              <Section
                title="Lineup"
                body="Teams, artists, speakers or cast. Mark up to 3 headliners."
                aside={
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={lineup.fields.length >= 20}
                    onClick={() =>
                      lineup.append({ name: '', role: '', headliner: lineup.fields.length === 0 })
                    }
                  >
                    <Icon name="plus" size={14} /> Add
                  </Button>
                }
              >
                {lineup.fields.length === 0 ? (
                  <p className="text-sm text-ink-dim">Nobody added yet.</p>
                ) : (
                  <div className="space-y-3">
                    {lineup.fields.map((f, i) => (
                      <div
                        key={f.id}
                        className="grid items-end gap-3 sm:grid-cols-[1fr_180px_auto_auto]"
                      >
                        <Input
                          label={i === 0 ? 'Name' : undefined}
                          placeholder="Karachi Kings"
                          error={de?.lineup?.[i]?.name?.message}
                          {...register(`details.lineup.${i}.name`)}
                        />
                        <Input
                          label={i === 0 ? 'Role' : undefined}
                          placeholder="Team / Headline set / Keynote"
                          {...register(`details.lineup.${i}.role`)}
                        />
                        <label className="flex h-11 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="size-4 accent-[var(--brand)]"
                            {...register(`details.lineup.${i}.headliner`)}
                          />
                          Headliner
                        </label>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Remove"
                          onClick={() => lineup.remove(i)}
                        >
                          <Icon name="x" size={16} />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                <FieldError message={de?.lineup?.message ?? de?.lineup?.root?.message} />
              </Section>
            </>
          )}

          {/* ── 2. Schedule ── */}
          {step === 'schedule' && (
            <>
              <Section
                title="When"
                body="Times are in your local time zone. Sales must close before the event starts."
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    type="datetime-local"
                    label="Starts"
                    error={errors.startsAt?.message}
                    {...register('startsAt')}
                  />
                  <Input
                    type="datetime-local"
                    label="Ends"
                    error={errors.endsAt?.message}
                    {...register('endsAt')}
                  />
                  <Controller
                    control={control}
                    name="details.doorsAt"
                    render={({ field }) => (
                      <Input
                        type="datetime-local"
                        label="Gates open"
                        hint="Up to 6 hours before the start. Shown on tickets."
                        value={field.value ?? ''}
                        onChange={(e) => field.onChange(e.target.value || null)}
                        error={de?.doorsAt?.message}
                      />
                    )}
                  />
                  <div />
                  <Input
                    type="datetime-local"
                    label="Sales open"
                    error={errors.saleStart?.message}
                    {...register('saleStart')}
                  />
                  <Input
                    type="datetime-local"
                    label="Sales close"
                    error={errors.saleEnd?.message}
                    {...register('saleEnd')}
                  />
                </div>
              </Section>

              <Section
                title="More than one day?"
                body="Festivals, tournaments, conferences: one ticket is a pass for every day listed."
                aside={
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={sessions.fields.length >= 14}
                    onClick={() => {
                      const v = getValues()
                      const last = v.details.sessions.at(-1)
                      const base = last ? new Date(last.startsAt) : new Date(v.startsAt)
                      const start = new Date(base.getTime() + (last ? 86_400_000 : 0))
                      const len = last
                        ? new Date(last.endsAt).getTime() - new Date(last.startsAt).getTime()
                        : Math.min(new Date(v.endsAt).getTime() - start.getTime(), 8 * 3_600_000)
                      sessions.append({
                        label: `Day ${sessions.fields.length + 1}`,
                        startsAt: toLocalInput(start),
                        endsAt: toLocalInput(new Date(start.getTime() + Math.max(len, 3_600_000))),
                      })
                    }}
                  >
                    <Icon name="plus" size={14} /> Add a day
                  </Button>
                }
              >
                {sessions.fields.length === 0 ? (
                  <p className="text-sm text-ink-dim">A single date. Add days if it runs longer.</p>
                ) : (
                  <div className="space-y-3">
                    {sessions.fields.map((f, i) => (
                      <div
                        key={f.id}
                        className="grid items-start gap-3 sm:grid-cols-[120px_1fr_1fr_auto]"
                      >
                        <Input
                          label="Label"
                          error={de?.sessions?.[i]?.label?.message}
                          {...register(`details.sessions.${i}.label`)}
                        />
                        <Input
                          type="datetime-local"
                          label="Starts"
                          error={de?.sessions?.[i]?.startsAt?.message}
                          {...register(`details.sessions.${i}.startsAt`)}
                        />
                        <Input
                          type="datetime-local"
                          label="Ends"
                          error={de?.sessions?.[i]?.endsAt?.message}
                          {...register(`details.sessions.${i}.endsAt`)}
                        />
                        <Button
                          size="icon"
                          variant="ghost"
                          className="sm:mt-[26px]"
                          aria-label="Remove day"
                          onClick={() => sessions.remove(i)}
                        >
                          <Icon name="x" size={16} />
                        </Button>
                      </div>
                    ))}
                    <p className="text-xs text-ink-dim">
                      Every day must fall between the event start and end above.
                    </p>
                  </div>
                )}
              </Section>

              <Section
                title="Early-bird pricing"
                body="A discount on every tier until a date, to get sales moving."
                aside={
                  <Controller
                    control={control}
                    name="details.earlyBird"
                    render={({ field }) => (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="size-4 accent-[var(--brand)]"
                          checked={field.value !== null}
                          onChange={(e) => {
                            const v = getValues()
                            const mid = new Date(
                              (new Date(v.saleStart).getTime() + new Date(v.saleEnd).getTime()) / 2,
                            )
                            field.onChange(
                              e.target.checked ? { endsAt: toLocalInput(mid), pct: 15 } : null,
                            )
                          }}
                        />
                        Offer early-bird
                      </label>
                    )}
                  />
                }
              >
                {details.earlyBird ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      type="datetime-local"
                      label="Ends"
                      error={de?.earlyBird?.endsAt?.message}
                      {...register('details.earlyBird.endsAt')}
                    />
                    <Input
                      type="number"
                      label="Discount (%)"
                      min={5}
                      max={50}
                      error={de?.earlyBird?.pct?.message}
                      {...register('details.earlyBird.pct', { valueAsNumber: true })}
                    />
                  </div>
                ) : (
                  <p className="text-sm text-ink-dim">No early-bird discount.</p>
                )}
              </Section>
            </>
          )}

          {/* ── 3. Venue ── */}
          {step === 'venue' && (
            <>
              <Section
                title="Where"
                body={
                  locked
                    ? 'Fixed while the event is on sale.'
                    : 'Use a saved venue, or build your own: own a stadium, run a hall or hire a ground? Shape it from a template.'
                }
                aside={
                  !locked && (
                    <Tabs
                      value={venue.mode}
                      onValueChange={(m) =>
                        setValue(
                          'venue',
                          m === 'custom'
                            ? customVenueValue('stadium')
                            : { mode: 'existing', venueId: venues.data?.items[0]?.id ?? 0 },
                          { shouldDirty: true },
                        )
                      }
                      items={[
                        { value: 'existing', label: 'Saved venue' },
                        { value: 'custom', label: 'Build a venue' },
                      ]}
                    />
                  )
                }
              >
                <fieldset disabled={locked} className="space-y-5">
                  {venue.mode === 'existing' ? (
                    <>
                      <Select
                        label="Venue"
                        value={venue.venueId ? String(venue.venueId) : undefined}
                        onValueChange={(v) =>
                          setValue(
                            'venue',
                            { mode: 'existing', venueId: Number(v) },
                            { shouldDirty: true, shouldValidate: true },
                          )
                        }
                        options={venueOptions}
                        placeholder={venues.isLoading ? 'Loading venues…' : 'Pick a venue'}
                      />
                      {savedVenue?.info && (
                        <div className="rounded-2xl bg-surface-2 p-4 text-sm">
                          <p>{savedVenue.info.address}</p>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {savedVenue.info.facilities.map((f) => (
                              <span
                                key={f}
                                className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-ink-dim"
                              >
                                {FACILITY_LABEL[f]}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Input
                          label="Venue name"
                          placeholder="Expo Centre Hall 2"
                          error={venueErrors?.name?.message}
                          {...register('venue.name')}
                        />
                        <Input
                          label="City"
                          placeholder="Karachi"
                          error={venueErrors?.city?.message}
                          {...register('venue.city')}
                        />
                      </div>
                      <div className="space-y-2">
                        <span className="text-sm font-medium">What kind of place?</span>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-5">
                          {KINDS.map((k) => (
                            <button
                              key={k}
                              type="button"
                              aria-pressed={venue.kind === k}
                              onClick={() =>
                                setValue(
                                  'venue',
                                  {
                                    ...venue,
                                    kind: k,
                                    params: structuredClone(DEFAULT_PARAMS[k]) as unknown as Record<
                                      string,
                                      unknown
                                    >,
                                  },
                                  { shouldDirty: true },
                                )
                              }
                              className={cn(
                                'rounded-2xl border p-3 text-left transition-colors',
                                venue.kind === k
                                  ? 'border-brand bg-brand/8'
                                  : 'border-line hover:border-line-strong',
                              )}
                            >
                              <span className="block text-sm font-semibold capitalize">{k}</span>
                              <span className="mt-0.5 block text-[11px] leading-snug text-ink-dim">
                                {KIND_BLURB[k]}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="mb-3 text-sm font-medium">Shape it</p>
                        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                          {VENUE_FIELDS[venue.kind].map((f) => (
                            <ParamControl
                              key={`${venue.kind}-${f.key}`}
                              field={f}
                              value={customValues[f.key]}
                              onChange={(v) =>
                                setValue(
                                  'venue.params',
                                  { ...customValues, [f.key]: v },
                                  { shouldDirty: true },
                                )
                              }
                            />
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="mb-3 text-sm font-medium">Venue details</p>
                        <VenueInfoFields
                          value={venue.info}
                          onChange={(info) => setValue('venue.info', info, { shouldDirty: true })}
                          errors={{
                            address: venueErrors?.info?.address?.message,
                            gates: venueErrors?.info?.gates?.message,
                            transport: venueErrors?.info?.transport?.message,
                          }}
                        />
                        <p className="mt-3 text-xs text-ink-dim">
                          Saved to your venues, so the next event here starts from it.
                        </p>
                      </div>
                    </>
                  )}
                  <FieldError message={venueError} />
                </fieldset>
              </Section>
              <Section
                title="Livestream (optional)"
                body="For hybrid events: the link is shown on tickets only."
              >
                <Input
                  label="Stream link"
                  placeholder="https://…"
                  error={de?.onlineUrl?.message}
                  {...register('details.onlineUrl')}
                />
              </Section>
            </>
          )}

          {/* ── 4. Tickets ── */}
          {step === 'tickets' && (
            <>
              <Section
                title="Ticket tiers"
                body="One price per tier in this venue. The colours match the seat map."
              >
                {tiers.length === 0 ? (
                  venues.isError || fetched.isError ? (
                    <div className="flex flex-wrap items-center gap-3 text-sm text-err">
                      Couldn’t load the venue.
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void (venues.isError ? venues.refetch() : fetched.refetch())}
                      >
                        Try again
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-ink-dim">
                      Pick a venue first.{' '}
                      <button
                        type="button"
                        className="text-brand hover:underline"
                        onClick={() => setStep('venue')}
                      >
                        Go to Venue
                      </button>
                    </p>
                  )
                ) : (
                  <div className="space-y-4">
                    {tiers.map((t, i) => (
                      <div key={t.tierKey} className="rounded-2xl border border-line p-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            <span
                              className="size-3 rounded-full"
                              style={{ background: TIERS[t.tierKey].color }}
                            />
                            {TIERS[t.tierKey].label}
                            <span className="text-xs font-normal text-ink-dim">
                              {(tierCapacity.get(t.tierKey) ?? 0).toLocaleString('en-PK')} places
                            </span>
                          </div>
                          <Controller
                            control={control}
                            name={`tiers.${i}.visibility`}
                            render={({ field }) => (
                              <label className="flex items-center gap-2 text-xs text-ink-dim">
                                <input
                                  type="checkbox"
                                  className="size-4 accent-[var(--brand)]"
                                  checked={field.value === 'HIDDEN'}
                                  onChange={(e) =>
                                    field.onChange(e.target.checked ? 'HIDDEN' : 'PUBLIC')
                                  }
                                />
                                Not on public sale (guest list only)
                              </label>
                            )}
                          />
                        </div>
                        <div className="grid items-start gap-3 sm:grid-cols-2 2xl:grid-cols-[minmax(0,1fr)_140px_140px]">
                          <div className="sm:col-span-2 2xl:col-span-1">
                            <Input
                              label="Name shown to buyers"
                              disabled={locked}
                              error={errors.tiers?.[i]?.name?.message}
                              {...register(`tiers.${i}.name`)}
                            />
                          </div>
                          <Input
                            label="Price (Rs)"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            className="mono"
                            error={errors.tiers?.[i]?.price?.message}
                            {...register(`tiers.${i}.price`, { valueAsNumber: true })}
                          />
                          <Input
                            label="Cap (optional)"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            placeholder="All"
                            className="mono"
                            error={errors.tiers?.[i]?.cap?.message}
                            {...register(`tiers.${i}.cap`, {
                              setValueAs: (v: string | number | null) =>
                                v === '' || v === null || Number.isNaN(Number(v))
                                  ? null
                                  : Number(v),
                            })}
                          />
                        </div>
                        <div className="mt-3">
                          <Input
                            label="Perks (optional)"
                            placeholder="Lounge access, free parking"
                            error={errors.tiers?.[i]?.perks?.message}
                            {...register(`tiers.${i}.perks`)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <FieldError message={tierError} />
              </Section>

              <Section title="Selling rules">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Controller
                    control={control}
                    name="maxPerOrder"
                    render={({ field }) => (
                      <Select
                        label="Max tickets per order"
                        value={String(field.value)}
                        onValueChange={(v) => field.onChange(Number(v))}
                        options={Array.from({ length: MAX_PER_ORDER }, (_, i) => ({
                          value: String(i + 1),
                          label: String(i + 1),
                        }))}
                      />
                    )}
                  />
                  <Controller
                    control={control}
                    name="details.refundPolicy"
                    render={({ field }) => (
                      <Select
                        label="Refund policy"
                        value={field.value}
                        onValueChange={(v) => field.onChange(RefundPolicy.parse(v))}
                        options={RefundPolicy.options.map((r) => ({
                          value: r,
                          label: REFUND_LABEL[r],
                        }))}
                      />
                    )}
                  />
                  <Controller
                    control={control}
                    name="details.feeMode"
                    render={({ field }) => (
                      <Select
                        label="5% service fee"
                        value={field.value}
                        onValueChange={(v) => field.onChange(v as 'PASS' | 'ABSORB')}
                        options={[
                          { value: 'PASS', label: 'Buyer pays it' },
                          { value: 'ABSORB', label: 'I absorb it' },
                        ]}
                      />
                    )}
                  />
                </div>
                <p className="mt-3 text-xs text-ink-dim">
                  Customers can cancel for a full refund within the policy window. You can refund
                  anyone, any time, from the event page.
                </p>
              </Section>
            </>
          )}

          {/* ── 5. Details & policies ── */}
          {step === 'details' && (
            <>
              <Section
                title="FAQs"
                body="Answer the questions people message you about."
                aside={
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={faqs.fields.length >= 12}
                    onClick={() => faqs.append({ q: '', a: '' })}
                  >
                    <Icon name="plus" size={14} /> Add question
                  </Button>
                }
              >
                {faqs.fields.length === 0 ? (
                  <p className="text-sm text-ink-dim">No questions yet.</p>
                ) : (
                  <div className="space-y-4">
                    {faqs.fields.map((f, i) => (
                      <div key={f.id} className="grid gap-3 rounded-2xl border border-line p-4">
                        <div className="flex items-end gap-2">
                          <div className="flex-1">
                            <Input
                              label="Question"
                              placeholder="Can I bring food?"
                              error={de?.faqs?.[i]?.q?.message}
                              {...register(`details.faqs.${i}.q`)}
                            />
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label="Remove question"
                            onClick={() => faqs.remove(i)}
                          >
                            <Icon name="x" size={16} />
                          </Button>
                        </div>
                        <TextArea
                          label="Answer"
                          rows={2}
                          error={de?.faqs?.[i]?.a?.message}
                          {...register(`details.faqs.${i}.a`)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </Section>

              <Section title="At the venue">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextArea
                    label="Allowed"
                    placeholder="Flags, sealed water, small bags"
                    error={de?.allowed?.message}
                    {...register('details.allowed')}
                  />
                  <TextArea
                    label="Not allowed"
                    placeholder="Glass bottles, fireworks, selfie sticks"
                    error={de?.prohibited?.message}
                    {...register('details.prohibited')}
                  />
                  <TextArea
                    label="Parking"
                    error={de?.parking?.message}
                    {...register('details.parking')}
                  />
                  <TextArea
                    label="Accessibility"
                    placeholder="Wheelchair spaces, lifts, companion seats"
                    error={de?.accessibility?.message}
                    {...register('details.accessibility')}
                  />
                  <Input
                    label="Dress code"
                    placeholder="Smart casual"
                    error={de?.dressCode?.message}
                    {...register('details.dressCode')}
                  />
                </div>
              </Section>

              <Section title="Contact, sponsors and terms">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Contact email for attendees"
                    type="email"
                    error={de?.contactEmail?.message}
                    {...register('details.contactEmail')}
                  />
                  <Input
                    label="Contact phone"
                    placeholder="03001234567"
                    error={de?.contactPhone?.message}
                    {...register('details.contactPhone')}
                  />
                </div>
                <div className="mt-4 space-y-4">
                  <Controller
                    control={control}
                    name="details.sponsors"
                    render={({ field }) => (
                      <ListInput
                        label="Sponsors"
                        placeholder="Rapid Cola, Indus Telecom"
                        hint="Comma separated."
                        value={field.value.map((s) => s.name)}
                        onChange={(names) => field.onChange(names.map((name) => ({ name })))}
                        error={de?.sponsors?.message}
                      />
                    )}
                  />
                  <TextArea
                    label="Terms"
                    rows={3}
                    error={de?.terms?.message}
                    {...register('details.terms')}
                  />
                </div>
              </Section>
            </>
          )}

          {/* ── 6. Media ── */}
          {step === 'media' && (
            <>
              <Section title="Poster" body="The main image on cards and the event page.">
                <div className="grid gap-5 sm:grid-cols-[260px_1fr]">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-2xl">
                    <Poster hue={hue} category={category} image={posterUrl ?? event?.posterUrl} />
                  </div>
                  <div className="space-y-3">
                    <label className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm text-ink-dim transition-colors focus-within:ring-2 focus-within:ring-brand/60 hover:border-ink-dim hover:text-ink">
                      <Icon name="plus" size={16} />{' '}
                      {posterUrl ? 'Replace image' : 'Upload image (≤ 1 MB)'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          readImage(e.target.files?.[0], 1_000_000, (url) =>
                            setValue('posterUrl', url, { shouldDirty: true, shouldValidate: true }),
                          )
                          e.target.value = ''
                        }}
                      />
                    </label>
                    {posterUrl ? (
                      <button
                        type="button"
                        className="text-xs text-ink-dim underline-offset-2 hover:text-ink hover:underline"
                        onClick={() => setValue('posterUrl', null, { shouldDirty: true })}
                      >
                        Remove image
                      </button>
                    ) : (
                      <ParamControl
                        field={{
                          key: 'hue',
                          label: 'Generated poster colour',
                          type: 'range',
                          min: 0,
                          max: 359,
                        }}
                        value={hue}
                        format={(n) => `${n}°`}
                        onChange={(v) => setValue('posterHue', Number(v), { shouldDirty: true })}
                      />
                    )}
                    <FieldError message={errors.posterUrl?.message} />
                  </div>
                </div>
              </Section>
              <Section
                title="Gallery"
                body="Up to 4 more photos: past editions, the venue, the stage."
              >
                <Controller
                  control={control}
                  name="details.gallery"
                  render={({ field }) => (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {field.value.map((src, i) => (
                        <div
                          key={i}
                          className="group relative aspect-square overflow-hidden rounded-2xl bg-surface-2"
                        >
                          <img src={src} alt="" className="size-full object-cover" />
                          <button
                            type="button"
                            aria-label="Remove photo"
                            onClick={() => field.onChange(field.value.filter((_, j) => j !== i))}
                            className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-black/60 text-white"
                          >
                            <Icon name="x" size={14} />
                          </button>
                        </div>
                      ))}
                      {field.value.length < 4 && (
                        <label className="grid aspect-square cursor-pointer place-items-center rounded-2xl border border-dashed border-line text-sm text-ink-dim hover:text-ink">
                          <span className="flex flex-col items-center gap-1">
                            <Icon name="camera" size={20} /> Add photo
                          </span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="sr-only"
                            onChange={(e) => {
                              readImage(e.target.files?.[0], 500_000, (url) =>
                                field.onChange([...field.value, url]),
                              )
                              e.target.value = ''
                            }}
                          />
                        </label>
                      )}
                    </div>
                  )}
                />
              </Section>
              <Section title="Promo video (optional)">
                <Input
                  label="Video link"
                  placeholder="https://youtube.com/…"
                  error={de?.videoUrl?.message}
                  {...register('details.videoUrl')}
                />
              </Section>
            </>
          )}

          {/* ── 7. Review ── */}
          {step === 'review' && (
            <Section
              title="Ready to go?"
              body="Drafts can be saved any time. Submitting sends it to an admin for approval."
            >
              <ul className="grid gap-2 sm:grid-cols-2">
                {checklist.map((c) => (
                  <li key={c.label}>
                    <button
                      type="button"
                      onClick={() => setStep(c.step)}
                      className="flex w-full items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-left text-sm hover:bg-surface-2"
                    >
                      <span
                        className={cn(
                          'grid size-6 place-items-center rounded-full',
                          c.ok
                            ? 'bg-ok text-white'
                            : c.soft
                              ? 'bg-warn/20 text-warn'
                              : 'bg-err/15 text-err',
                        )}
                      >
                        <Icon name={c.ok ? 'check' : c.soft ? 'alert' : 'x'} size={13} />
                      </span>
                      {c.label}
                      {!c.ok && (
                        <span className="ml-auto text-xs text-ink-dim">
                          {c.soft ? 'recommended' : 'required'}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
              <dl className="mt-6 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {(
                  [
                    [
                      'Starts',
                      all.startsAt
                        ? `${formatDate(iso(all.startsAt))} · ${formatTime(iso(all.startsAt))}`
                        : '—',
                    ],
                    [
                      'Venue',
                      venue.mode === 'existing'
                        ? (savedVenue?.name ?? '—')
                        : venue.name || 'New venue',
                    ],
                    ['Capacity', stats ? stats.capacity.toLocaleString('en-PK') : '—'],
                    [
                      'Prices',
                      tiers.length
                        ? `${formatPrice(Math.min(...tiers.map((t) => t.price)) * 100)} – ${formatPrice(Math.max(...tiers.map((t) => t.price)) * 100)}`
                        : '—',
                    ],
                    ['Refunds', REFUND_LABEL[details.refundPolicy ?? '48H']],
                    ['Age', AGE_LABEL[details.ageLimit ?? 'ALL']],
                    ['Days', details.sessions?.length ? String(details.sessions.length) : '1'],
                    [
                      'Lineup',
                      details.lineup?.length ? details.lineup.map((p) => p.name).join(', ') : '—',
                    ],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3 border-b border-line py-1.5">
                    <dt className="text-ink-dim">{k}</dt>
                    <dd className="truncate text-right">{v}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}

          <div className="flex justify-between gap-3">
            <Button
              variant="ghost"
              disabled={stepIndex === 0}
              onClick={() => setStep(STEPS[stepIndex - 1].key)}
            >
              <Icon name="chevron-left" size={16} /> Back
            </Button>
            {stepIndex < STEPS.length - 1 && (
              <Button variant="outline" onClick={() => setStep(STEPS[stepIndex + 1].key)}>
                Next: {STEPS[stepIndex + 1].label} <Icon name="chevron-right" size={16} />
              </Button>
            )}
          </div>
        </form>

        <aside className="space-y-6 lg:col-start-2 xl:sticky xl:top-24 xl:col-start-auto xl:self-start">
          <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
            <div className="relative aspect-[4/3]">
              <Poster hue={hue} category={category} image={posterUrl ?? event?.posterUrl} />
              <p className="absolute right-3 bottom-3 left-3 line-clamp-2 text-lg font-bold text-[#f4efe6] drop-shadow">
                {title || 'Your event'}
              </p>
            </div>
            <div className="space-y-1 p-4 text-xs text-ink-dim">
              {all.startsAt && (
                <p>
                  {formatDate(iso(all.startsAt))} · {formatTime(iso(all.startsAt))}
                </p>
              )}
              <p>
                {EVENT_TYPE_LABEL[details.eventType ?? 'CONCERT']} ·{' '}
                {AGE_LABEL[details.ageLimit ?? 'ALL']}
              </p>
            </div>
          </section>
          <section className="rounded-[var(--radius-card)] border border-line bg-surface p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Seat map</h2>
              {stats && <Badge tone="brand">{stats.capacity.toLocaleString('en-PK')}</Badge>}
            </div>
            <div className="aspect-square rounded-2xl bg-surface-2 p-3">
              {layout ? (
                <VenuePreview layout={layout} />
              ) : fetched.isError ? (
                <p className="grid h-full place-items-center text-sm text-ink-dim">
                  Preview unavailable
                </p>
              ) : (
                <Skeleton className="h-full w-full" />
              )}
            </div>
            {stats && (
              <p className="mt-3 text-xs text-ink-dim">
                {stats.zones} zones · {stats.seats.toLocaleString('en-PK')} seats ·{' '}
                {stats.standing.toLocaleString('en-PK')} standing
              </p>
            )}
          </section>
        </aside>
      </div>

      {/* Portaled: the page transition's transform would otherwise pin it to the page, not the screen. */}
      {createPortal(
        <div className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 border-t border-line bg-bg md:bottom-0">
          <Container className="flex items-center justify-end gap-3 py-3">
            <p className="mr-auto hidden text-sm text-ink-dim sm:block">
              Step {stepIndex + 1} of {STEPS.length} ·{' '}
              {isDirty ? 'Unsaved changes' : 'All changes saved'}
            </p>
            <Button
              type="submit"
              form="event-form"
              variant={event?.status === 'DRAFT' || !event ? 'outline' : 'primary'}
              loading={isSubmitting && action === 'stay'}
              disabled={isSubmitting}
            >
              {event && event.status !== 'DRAFT' ? 'Save changes' : 'Save draft'}
            </Button>
            {(!event || event.status === 'DRAFT') && (
              <Button
                type="button"
                loading={isSubmitting && action === 'submit'}
                disabled={isSubmitting}
                onClick={() => {
                  setAction('submit')
                  void run('submit')()
                }}
              >
                <Icon name="send" size={16} /> Save & submit
              </Button>
            )}
          </Container>
        </div>,
        document.body,
      )}

      <Dialog
        open={blocker.state === 'blocked'}
        onOpenChange={(o) => !o && blocker.reset?.()}
        title="Leave without saving?"
        description="Your changes to this event will be lost."
        footer={
          <>
            <Button variant="ghost" onClick={() => blocker.reset?.()}>
              Keep editing
            </Button>
            <Button variant="danger" onClick={() => blocker.proceed?.()}>
              Discard changes
            </Button>
          </>
        }
      />
    </Container>
  )
}
