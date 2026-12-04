// Confetti in the tier color, for the booking success moment (ROADMAP §2, signature 7).
// A plain canvas burst: no library, nothing left running afterwards. Skipped with reduced motion.

import { useEffect, useRef } from 'react'
import { useReducedMotion } from '@/motion/useReducedMotion'

export function Confetti({ colors, fire }: { colors: string[]; fire: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    const canvas = ref.current
    if (!fire || reduced || !canvas) return
    const ctx = canvas.getContext('2d')!
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const resize = () => {
      canvas.width = canvas.clientWidth * dpr
      canvas.height = canvas.clientHeight * dpr
    }
    resize()
    // CSS variables → real colors the canvas can paint.
    const css = getComputedStyle(canvas)
    const palette = colors.map((c) =>
      c.startsWith('var(') ? css.getPropertyValue(c.slice(4, -1)).trim() || '#fff' : c,
    )
    const W = canvas.width
    const H = canvas.height
    const parts = Array.from({ length: 160 }, (_, i) => {
      const side = i % 2 === 0 ? 0.3 : 0.7
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.3
      const speed = (9 + Math.random() * 10) * dpr
      return {
        x: W * side,
        y: H * 0.55,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        w: (5 + Math.random() * 6) * dpr,
        h: (8 + Math.random() * 8) * dpr,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        color: palette[i % palette.length],
        life: 0,
      }
    })
    let raf = 0
    const start = performance.now()
    const frame = (t: number) => {
      ctx.clearRect(0, 0, W, H)
      for (const p of parts) {
        p.vy += 0.32 * dpr
        p.vx *= 0.99
        p.vy *= 0.99
        p.x += p.vx
        p.y += p.vy
        p.rot += p.vr
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.globalAlpha = Math.max(0, 1 - (t - start) / 3200)
        ctx.fillStyle = p.color
        // Flip on one axis so the paper seems to tumble.
        ctx.fillRect(-p.w / 2, (-p.h / 2) * Math.cos(p.rot * 3), p.w, p.h * Math.cos(p.rot * 3))
        ctx.restore()
      }
      if (t - start < 3300) raf = requestAnimationFrame(frame)
      else ctx.clearRect(0, 0, W, H)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [fire, reduced, colors])

  return (
    <canvas
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-40 h-full w-full"
    />
  )
}
