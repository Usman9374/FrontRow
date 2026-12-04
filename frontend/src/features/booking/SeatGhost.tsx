// Signature moment 4 (ROADMAP §2): a picked seat pops, and a small ghost of it arcs from
// where you clicked into your selection. Motion off: no flight, the panel just updates.

import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useReducedMotion } from '@/motion/useReducedMotion'

interface Ghost {
  id: number
  color: string
  from: { x: number; y: number }
  to: { x: number; y: number }
}

/** Where the selection lives on screen right now: the panel, or the mobile bar. */
function cartTarget() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-cart-target]')) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight)
      return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 40) }
  }
  return null
}

export function useSeatGhosts() {
  const reduced = useReducedMotion()
  const [ghosts, setGhosts] = useState<Ghost[]>([])
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const seq = useRef(0)

  // The seat was picked where the pointer last went up.
  useEffect(() => {
    const on = (e: PointerEvent) => (pointer.current = { x: e.clientX, y: e.clientY })
    window.addEventListener('pointerup', on, true)
    return () => window.removeEventListener('pointerup', on, true)
  }, [])

  const launch = useCallback(
    (colors: string[]) => {
      if (reduced || !pointer.current) return
      const from = pointer.current
      // Wait a frame so a mobile bar that is just appearing has a position.
      requestAnimationFrame(() => {
        const to = cartTarget()
        if (!to) return
        setGhosts((g) => [
          ...g,
          ...colors.slice(0, 6).map((color, i) => ({
            id: ++seq.current,
            color,
            from: { x: from.x + i * 6, y: from.y },
            to,
          })),
        ])
      })
    },
    [reduced],
  )

  const done = useCallback((id: number) => setGhosts((g) => g.filter((x) => x.id !== id)), [])
  return { ghosts, launch, done }
}

export function SeatGhosts({ ghosts, done }: { ghosts: Ghost[]; done: (id: number) => void }) {
  return createPortal(
    <AnimatePresence>
      {ghosts.map((g, i) => {
        const dx = g.to.x - g.from.x
        const dy = g.to.y - g.from.y
        const lift = Math.min(160, 60 + Math.abs(dx) * 0.25)
        return (
          <motion.span
            key={g.id}
            aria-hidden
            className="pointer-events-none fixed z-[60] size-3.5 rounded-full"
            style={{
              left: g.from.x - 7,
              top: g.from.y - 7,
              background: g.color,
              boxShadow: `0 0 14px ${g.color}`,
            }}
            initial={{ x: 0, y: 0, scale: 1.4, opacity: 1 }}
            animate={{
              x: dx,
              y: [0, Math.min(0, dy) - lift, dy],
              scale: [1.4, 1.1, 0.5],
              opacity: [1, 1, 0.2],
            }}
            transition={{
              duration: 0.75,
              delay: i * 0.04,
              x: { duration: 0.75, delay: i * 0.04, ease: [0.3, 0, 0.6, 1] },
              y: { duration: 0.75, delay: i * 0.04, times: [0, 0.45, 1], ease: 'easeInOut' },
            }}
            onAnimationComplete={() => done(g.id)}
          />
        )
      })}
    </AnimatePresence>,
    document.body,
  )
}
