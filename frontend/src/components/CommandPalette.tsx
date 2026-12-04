// Cmd/Ctrl+K quick search: events as you type, plus jump-to links for your role.
// Arrow keys move, Enter opens, Esc closes.

import * as RDialog from '@radix-ui/react-dialog'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useEvents } from '@/api/events'
import { NAV } from '@/app/nav'
import { useSession } from '@/features/auth/session'
import { cn } from '@/lib/cn'
import { formatDate, formatPrice } from '@/lib/format'
import { dur, ease, springSoft } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { CATEGORY } from './categories'
import { isMac, useCommandPalette } from './paletteStore'
import { Icon, type IconName } from './Icon'

interface Item {
  id: string
  icon: IconName
  label: string
  hint?: string
  to: string
  hue?: number
}

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v)
  useEffect(() => {
    const t = window.setTimeout(() => setD(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return d
}

export function CommandPalette() {
  const { open, setOpen } = useCommandPalette()
  const navigate = useNavigate()
  const reduced = useReducedMotion()
  const role = useSession((s) => s.user?.role ?? 'GUEST')
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 180)
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(!useCommandPalette.getState().open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])

  useEffect(() => {
    if (!open) setQ('')
  }, [open])

  const events = useEvents(dq ? { q: dq, pageSize: 6 } : { sort: 'popular', pageSize: 4 }, open)

  const links = useMemo<Item[]>(() => {
    const base: Item[] = [
      ...NAV[role].map((n) => ({ id: `nav-${n.to}`, icon: n.icon, label: n.label, to: n.to })),
      ...Object.entries(CATEGORY).map(([k, c]) => ({
        id: `cat-${k}`,
        icon: c.icon,
        label: `${c.label} events`,
        to: `/events?category=${k}`,
      })),
    ]
    const seen = new Set<string>()
    const uniq = base.filter((i) => !seen.has(i.to) && seen.add(i.to))
    if (!dq) return uniq.slice(0, 5)
    const s = dq.toLowerCase()
    return uniq.filter((i) => i.label.toLowerCase().includes(s)).slice(0, 4)
  }, [role, dq])

  const eventItems: Item[] = (open && events.data?.items ? events.data.items : []).map((e) => ({
    id: `ev-${e.id}`,
    icon: CATEGORY[e.category].icon,
    label: e.title,
    hint: `${formatDate(e.startsAt)} · ${e.city} · from ${formatPrice(e.priceFrom)}`,
    to: `/events/${e.id}`,
    hue: e.posterHue,
  }))
  const searchAll: Item[] = dq
    ? [
        {
          id: 'all',
          icon: 'search',
          label: `Search all events for “${dq}”`,
          to: `/events?q=${encodeURIComponent(dq)}`,
        },
      ]
    : []
  const groups = [
    { title: dq ? 'Events' : 'Selling fastest', items: eventItems },
    { title: 'Jump to', items: [...searchAll, ...links] },
  ].filter((g) => g.items.length)
  const flat = groups.flatMap((g) => g.items)

  useEffect(() => setActive(0), [dq])
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const go = (it: Item | undefined) => {
    if (!it) return
    setOpen(false)
    navigate(it.to)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => (flat.length ? (a + 1) % flat.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => (flat.length ? (a - 1 + flat.length) % flat.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      go(flat[active])
    }
  }

  let idx = -1
  return (
    <RDialog.Root open={open} onOpenChange={setOpen}>
      <AnimatePresence>
        {open && (
          <RDialog.Portal forceMount>
            <RDialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: dur.base }}
              />
            </RDialog.Overlay>
            <RDialog.Content asChild forceMount aria-describedby={undefined}>
              <motion.div
                className="fixed top-[12vh] left-1/2 z-50 flex max-h-[70vh] w-[min(94vw,620px)] flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-3"
                initial={{ opacity: 0, x: '-50%', y: reduced ? 0 : -12, scale: reduced ? 1 : 0.98 }}
                animate={{ opacity: 1, x: '-50%', y: 0, scale: 1 }}
                exit={{ opacity: 0, x: '-50%', y: reduced ? 0 : -8, scale: reduced ? 1 : 0.98 }}
                transition={reduced ? { duration: dur.base, ease: ease.out } : springSoft}
                onKeyDown={onKeyDown}
              >
                <RDialog.Title className="sr-only">Quick search</RDialog.Title>
                <div className="flex items-center gap-3 border-b border-line px-4">
                  <Icon name="search" size={20} className="text-ink-dim" />
                  <input
                    autoFocus
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search events, venues, cities…"
                    className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-ink-dim/70"
                    role="combobox"
                    aria-expanded
                    aria-controls="cmdk-list"
                    aria-activedescendant={flat[active] ? `cmdk-${flat[active].id}` : undefined}
                  />
                  {events.isFetching && (
                    <span className="size-4 animate-spin rounded-full border-2 border-ink-dim border-r-transparent" />
                  )}
                  <kbd className="mono rounded-md border border-line px-1.5 py-0.5 text-[11px] text-ink-dim">
                    esc
                  </kbd>
                </div>
                <div
                  ref={listRef}
                  id="cmdk-list"
                  role="listbox"
                  className="overflow-y-auto p-2"
                  data-lenis-prevent
                >
                  {groups.length === 0 && (
                    <p className="px-3 py-10 text-center text-sm text-ink-dim">
                      {events.isFetching ? 'Searching…' : `Nothing matches “${dq}”.`}
                    </p>
                  )}
                  {groups.map((g) => (
                    <div key={g.title} className="mb-1">
                      <p className="mono px-3 pt-2 pb-1.5 text-[11px] tracking-[0.18em] text-ink-dim uppercase">
                        {g.title}
                      </p>
                      {g.items.map((it) => {
                        idx++
                        const i = idx
                        const on = i === active
                        return (
                          <button
                            key={it.id}
                            id={`cmdk-${it.id}`}
                            data-idx={i}
                            role="option"
                            aria-selected={on}
                            onMouseMove={() => setActive(i)}
                            onClick={() => go(it)}
                            className={cn(
                              'relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left',
                              on ? 'text-ink' : 'text-ink-dim',
                            )}
                          >
                            {on && (
                              <motion.span
                                layoutId="cmdk-active"
                                className="absolute inset-0 rounded-xl bg-surface-2"
                                transition={reduced ? { duration: 0 } : springSoft}
                              />
                            )}
                            <span
                              className="relative grid size-9 shrink-0 place-items-center rounded-lg border border-line"
                              style={
                                it.hue !== undefined
                                  ? {
                                      background: `linear-gradient(140deg, hsl(${it.hue} 80% 55%), hsl(${(it.hue + 40) % 360} 60% 25%))`,
                                      color: 'white',
                                    }
                                  : undefined
                              }
                            >
                              <Icon name={it.icon} size={18} />
                            </span>
                            <span className="relative min-w-0 flex-1">
                              <span className="block truncate font-medium text-ink">
                                {it.label}
                              </span>
                              {it.hint && (
                                <span className="mono block truncate text-xs text-ink-dim">
                                  {it.hint}
                                </span>
                              )}
                            </span>
                            {on && <Icon name="arrow" size={16} className="relative text-brand" />}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-ink-dim">
                  <span>
                    <kbd className="mono">↑↓</kbd> move
                  </span>
                  <span>
                    <kbd className="mono">↵</kbd> open
                  </span>
                  <span className="ml-auto mono">{isMac() ? '⌘' : 'Ctrl'} K</span>
                </div>
              </motion.div>
            </RDialog.Content>
          </RDialog.Portal>
        )}
      </AnimatePresence>
    </RDialog.Root>
  )
}
