// Reviews on the event page: the MongoDB create + read feature.
// GET/POST /api/events/:id/reviews (collection `reviews`). Everyone can read; customers
// who attended can write one each.

import { zodResolver } from '@hookform/resolvers/zod'
import { AnimatePresence, motion } from 'motion/react'
import { useId, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { useAddReview, useReviews } from '@/api/booking'
import type { ApiError } from '@/api/client'
import { ReviewBody, type Review } from '@/api/schemas'
import { Skeleton } from '@/components/Badge'
import { Button } from '@/components/Button'
import { Icon } from '@/components/Icon'
import { FieldError, Input, Label } from '@/components/Input'
import { toast } from '@/components/toasts'
import { useSession } from '@/features/auth/session'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'
import { springPop, springSoft } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'

const TAGS = ['atmosphere', 'view', 'sound', 'entry', 'food', 'value', 'service', 'family']
const PAGE = 5

function Stars({ value, size = 16 }: { value: number; size?: number }) {
  const uid = useId()
  return (
    <span className="inline-flex gap-0.5" aria-label={`${value} out of 5 stars`} role="img">
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} width={size} height={size} viewBox="0 0 24 24" aria-hidden>
          <defs>
            <linearGradient id={`${uid}-${n}`}>
              <stop
                offset={`${Math.max(0, Math.min(1, value - n + 1)) * 100}%`}
                stopColor="var(--tier-vip)"
              />
              <stop offset="0" stopColor="var(--line)" />
            </linearGradient>
          </defs>
          <path
            d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8Z"
            fill={`url(#${CSS.escape(`${uid}-${n}`)})`}
          />
        </svg>
      ))}
    </span>
  )
}

function StarPicker({
  value,
  onChange,
  error,
}: {
  value: number
  onChange: (n: number) => void
  error?: string
}) {
  const [hover, setHover] = useState(0)
  const reduced = useReducedMotion()
  const id = useId()
  const shown = hover || value
  const words = ['', 'Poor', 'Meh', 'Good', 'Great', 'Unforgettable']
  return (
    <div className="flex flex-col gap-1.5">
      <Label>Your rating</Label>
      <div className="flex items-center gap-3">
        <div
          role="radiogroup"
          aria-labelledby={id}
          className="flex"
          onMouseLeave={() => setHover(0)}
        >
          <span id={id} className="sr-only">
            Rating
          </span>
          {[1, 2, 3, 4, 5].map((n) => (
            <motion.button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={`${n} star${n === 1 ? '' : 's'}`}
              onMouseEnter={() => setHover(n)}
              onClick={() => onChange(n)}
              whileTap={reduced ? undefined : { scale: 0.8 }}
              animate={!reduced && value === n ? { scale: [1, 1.3, 1] } : { scale: 1 }}
              transition={springPop}
              className="p-0.5"
            >
              <svg width={30} height={30} viewBox="0 0 24 24" aria-hidden>
                <path
                  d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8Z"
                  fill={n <= shown ? 'var(--tier-vip)' : 'transparent'}
                  stroke={n <= shown ? 'var(--tier-vip)' : 'var(--ink-dim)'}
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                  style={{
                    filter: n <= shown ? 'drop-shadow(0 0 6px var(--tier-vip))' : undefined,
                    transition: 'fill 120ms, stroke 120ms',
                  }}
                />
              </svg>
            </motion.button>
          ))}
        </div>
        <span className="text-sm text-ink-dim">{words[shown]}</span>
      </div>
      <FieldError message={error} />
    </div>
  )
}

function ReviewForm({ eventId, onDone }: { eventId: number; onDone: () => void }) {
  const add = useAddReview(eventId)
  const bodyId = useId()
  const form = useForm<ReviewBody>({
    resolver: zodResolver(ReviewBody),
    defaultValues: { rating: 0, title: '', body: '', tags: [] },
  })
  const errors = form.formState.errors

  const submit = form.handleSubmit(async (values) => {
    try {
      await add.mutateAsync(values)
      toast.ok('Review posted', 'Thanks for telling others how it went.')
      onDone()
    } catch (e) {
      const err = e as ApiError
      if (err.field && err.field in values)
        form.setError(err.field as keyof ReviewBody, { message: err.message })
      else toast.err('Could not post your review', err.message)
    }
  })

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-4 rounded-[var(--radius-card)] border border-brand/30 bg-surface p-5"
    >
      <Controller
        control={form.control}
        name="rating"
        render={({ field }) => (
          <StarPicker
            value={field.value}
            onChange={field.onChange}
            error={errors.rating?.message}
          />
        )}
      />
      <Input
        label="Title"
        placeholder="Electric atmosphere"
        maxLength={80}
        {...form.register('title')}
        error={errors.title?.message}
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={bodyId}>Your review</Label>
        <textarea
          id={bodyId}
          rows={4}
          maxLength={1000}
          placeholder="What was the view like? How was entry, sound, food?"
          aria-invalid={errors.body ? true : undefined}
          className={cn(
            'resize-y rounded-xl border bg-surface px-3 py-2.5 text-[15px] text-ink outline-none placeholder:text-ink-dim/70',
            'focus:border-brand focus:shadow-[0_0_0_4px_var(--brand-glow)]',
            errors.body ? 'border-err' : 'border-line',
          )}
          {...form.register('body')}
        />
        <FieldError message={errors.body?.message} />
      </div>
      <Controller
        control={form.control}
        name="tags"
        render={({ field }) => {
          const tags = field.value ?? []
          return (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Tags (up to 5)</legend>
              <div className="flex flex-wrap gap-1.5">
                {TAGS.map((t) => {
                  const on = tags.includes(t)
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={on}
                      disabled={!on && tags.length >= 5}
                      onClick={() =>
                        field.onChange(on ? tags.filter((x) => x !== t) : [...tags, t])
                      }
                      className={cn(
                        'h-7 rounded-full border px-3 text-xs transition-colors disabled:opacity-40',
                        on
                          ? 'border-brand bg-brand/15 text-ink'
                          : 'border-line text-ink-dim hover:text-ink',
                      )}
                    >
                      {t}
                    </button>
                  )
                })}
              </div>
            </fieldset>
          )
        }}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={add.isPending}>
          Post review
        </Button>
      </div>
    </form>
  )
}

function ReviewCard({ r }: { r: Review }) {
  const me = useSession((s) => s.user?.id) === r.userId
  return (
    <article
      className={cn(
        'rounded-[var(--radius-card)] border bg-surface p-5',
        me ? 'border-brand/40' : 'border-line',
      )}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-9 place-items-center rounded-full bg-surface-2 text-sm font-semibold"
        >
          {r.userName[0]}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {r.userName} {me && <span className="text-xs text-brand">(you)</span>}
          </p>
          <p className="text-xs text-ink-dim">{formatDate(r.createdAt)} · attended</p>
        </div>
        <Stars value={r.rating} />
      </div>
      <h3 className="mt-3 font-sans text-base font-semibold tracking-normal">{r.title}</h3>
      <p className="mt-1 text-sm text-ink-dim">{r.body}</p>
      {r.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {r.tags.map((t) => (
            <span
              key={t}
              className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] text-ink-dim"
            >
              #{t}
            </span>
          ))}
        </div>
      )}
    </article>
  )
}

export function Reviews({ eventId, ended }: { eventId: number; ended: boolean }) {
  const reviews = useReviews(eventId)
  const navigate = useNavigate()
  const user = useSession((s) => s.user)
  const reduced = useReducedMotion()
  const [writing, setWriting] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const d = reviews.data

  return (
    <section id="reviews" aria-labelledby="reviews-h" className="mt-16 scroll-mt-24">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h2 id="reviews-h" className="text-2xl font-semibold">
          Reviews{' '}
          {d && d.count > 0 && <span className="mono text-base text-ink-dim">{d.count}</span>}
        </h2>
        {d?.canReview && !writing && (
          <Button onClick={() => setWriting(true)}>
            <Icon name="sparkle" size={16} /> Write a review
          </Button>
        )}
        {d && !d.canReview && !user && (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              navigate(`/login?next=${encodeURIComponent(`/events/${eventId}#reviews`)}`)
            }
          >
            Log in to review
          </Button>
        )}
      </div>

      {!d ? (
        reviews.isError ? (
          <div className="flex flex-wrap items-center gap-3 text-sm text-err">
            Couldn’t load reviews: {(reviews.error as Error).message}
            <Button size="sm" variant="outline" onClick={() => void reviews.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        )
      ) : (
        <div className="grid gap-6 md:grid-cols-[260px_minmax(0,1fr)]">
          <div className="h-fit rounded-[var(--radius-card)] border border-line bg-surface p-5">
            {d.count ? (
              <>
                <p className="font-display text-5xl font-bold">{d.average.toFixed(1)}</p>
                <Stars value={d.average} size={18} />
                <p className="mt-1 text-xs text-ink-dim">
                  from {d.count} attendee{d.count === 1 ? '' : 's'}
                </p>
                <div className="mt-4 space-y-1.5">
                  {[5, 4, 3, 2, 1].map((n) => {
                    const c = d.breakdown[n - 1]
                    return (
                      <div key={n} className="flex items-center gap-2 text-xs">
                        <span className="mono w-3 text-ink-dim">{n}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                          <motion.div
                            className="h-full rounded-full bg-[var(--tier-vip)]"
                            initial={{ width: 0 }}
                            whileInView={{ width: `${(c / d.count) * 100}%` }}
                            viewport={{ once: true }}
                            transition={reduced ? { duration: 0 } : springSoft}
                          />
                        </div>
                        <span className="mono w-5 text-right text-ink-dim">{c}</span>
                      </div>
                    )
                  })}
                </div>
              </>
            ) : (
              <p className="text-sm text-ink-dim">
                {ended
                  ? 'No reviews yet.'
                  : 'No reviews yet. They open to ticket holders once the event starts.'}
              </p>
            )}
            {d.reason && user && (
              <p className="mt-4 flex gap-2 border-t border-line pt-4 text-xs text-ink-dim">
                <Icon name="lock" size={14} className="shrink-0" /> {d.reason}
              </p>
            )}
          </div>

          <div className="space-y-4">
            <AnimatePresence initial={false}>
              {writing && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <ReviewForm eventId={eventId} onDone={() => setWriting(false)} />
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence initial={false}>
              {d.items.slice(0, shown).map((r) => (
                <motion.div
                  key={r._id}
                  layout={!reduced}
                  initial={{ opacity: 0, y: reduced ? 0 : -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={springSoft}
                >
                  <ReviewCard r={r} />
                </motion.div>
              ))}
            </AnimatePresence>
            {d.items.length > shown && (
              <Button
                variant="outline"
                className="w-full"
                onClick={() => setShown((n) => n + PAGE)}
              >
                Show more reviews
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
