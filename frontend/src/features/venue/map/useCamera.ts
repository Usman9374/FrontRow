// Pan/zoom state for the map. Button and zone zooms are tweened (never a jump);
// the wheel and pinch follow the hand directly. Motion off → every move is instant.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '@/motion/useReducedMotion'
import type { Box } from './mapIndex'

export interface Cam {
  x: number
  y: number
  scale: number
}

export interface Size {
  w: number
  h: number
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

export function fitCam(bounds: Size, size: Size, pad = 0.94): Cam {
  if (!size.w || !size.h) return { scale: 1, x: 0, y: 0 }
  const scale = Math.min(size.w / bounds.w, size.h / bounds.h) * pad
  return {
    scale,
    x: (size.w - bounds.w * scale) / 2,
    y: (size.h - bounds.h * scale) / 2,
  }
}

export function useCamera(bounds: Size, size: Size, maxScale: number) {
  const reduced = useReducedMotion()
  const fit = fitCam(bounds, size)
  const [cam, setCamRaw] = useState<Cam>(fit)
  const camRef = useRef(cam)
  camRef.current = cam
  const raf = useRef(0)

  const clamp = useCallback(
    (c: Cam): Cam => {
      const f = fitCam(bounds, size)
      const scale = Math.min(Math.max(c.scale, f.scale * 0.7), Math.max(maxScale, f.scale * 1.5))
      // Keep the venue's centre region on screen.
      const x = Math.min(Math.max(c.x, size.w / 2 - bounds.w * scale), size.w / 2)
      const y = Math.min(Math.max(c.y, size.h / 2 - bounds.h * scale), size.h / 2)
      return { x, y, scale }
    },
    [bounds, size, maxScale],
  )

  const stop = () => cancelAnimationFrame(raf.current)

  const setCam = useCallback(
    (c: Cam | ((prev: Cam) => Cam)) => {
      stop()
      setCamRaw((prev) => clamp(typeof c === 'function' ? c(prev) : c))
    },
    [clamp],
  )

  const animateTo = useCallback(
    (target: Cam, ms = 520) => {
      stop()
      const to = clamp(target)
      if (reduced) {
        setCamRaw(to)
        return
      }
      const from = camRef.current
      const t0 = performance.now()
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / ms)
        const e = ease(k)
        // Interpolate zoom in log space so it feels even at every scale.
        const scale = Math.exp(
          Math.log(from.scale) + (Math.log(to.scale) - Math.log(from.scale)) * e,
        )
        // Keep the screen point that maps between both views moving in a straight line.
        const cx0 = (size.w / 2 - from.x) / from.scale
        const cy0 = (size.h / 2 - from.y) / from.scale
        const cx1 = (size.w / 2 - to.x) / to.scale
        const cy1 = (size.h / 2 - to.y) / to.scale
        const cx = cx0 + (cx1 - cx0) * e
        const cy = cy0 + (cy1 - cy0) * e
        setCamRaw({ scale, x: size.w / 2 - cx * scale, y: size.h / 2 - cy * scale })
        if (k < 1) raf.current = requestAnimationFrame(step)
      }
      raf.current = requestAnimationFrame(step)
    },
    [clamp, reduced, size],
  )

  /** Zoom by a factor around a screen point (default: the centre). */
  const zoomAt = useCallback(
    (factor: number, at?: { x: number; y: number }, animate = false) => {
      const c = camRef.current
      const p = at ?? { x: size.w / 2, y: size.h / 2 }
      const scale = c.scale * factor
      const wx = (p.x - c.x) / c.scale
      const wy = (p.y - c.y) / c.scale
      const next = { scale, x: p.x - wx * scale, y: p.y - wy * scale }
      if (animate) animateTo(next, 320)
      else setCam(next)
    },
    [animateTo, setCam, size],
  )

  const zoomToBox = useCallback(
    (b: Box, minScale = 0) => {
      const bw = b.x1 - b.x0
      const bh = b.y1 - b.y0
      const scale = Math.max(
        Math.min(size.w / bw, size.h / bh, maxScale) * 0.86,
        Math.min(minScale, maxScale),
      )
      animateTo(
        {
          scale,
          x: size.w / 2 - ((b.x0 + b.x1) / 2) * scale,
          y: size.h / 2 - ((b.y0 + b.y1) / 2) * scale,
        },
        700,
      )
    },
    [animateTo, size, maxScale],
  )

  const fitAll = useCallback(() => animateTo(fitCam(bounds, size)), [animateTo, bounds, size])

  // A new layout starts from the fitted view. A resize (a phone's address bar sliding away,
  // a rotation) keeps the spot you were looking at, unless you were looking at all of it.
  const prev = useRef<{ bounds: Size; size: Size } | null>(null)
  useEffect(() => {
    const was = prev.current
    prev.current = { bounds, size }
    stop()
    const sameLayout = was && was.bounds.w === bounds.w && was.bounds.h === bounds.h
    if (!sameLayout || !was.size.w || !was.size.h) {
      setCamRaw(fitCam(bounds, size))
      return
    }
    setCamRaw((c) => {
      const wasFit = fitCam(bounds, was.size)
      if (Math.abs(c.scale - wasFit.scale) / wasFit.scale < 0.02) return fitCam(bounds, size)
      const cx = (was.size.w / 2 - c.x) / c.scale
      const cy = (was.size.h / 2 - c.y) / c.scale
      return { scale: c.scale, x: size.w / 2 - cx * c.scale, y: size.h / 2 - cy * c.scale }
    })
  }, [bounds, size])

  useEffect(() => stop, [])

  return { cam, fit, setCam, animateTo, zoomAt, zoomToBox, fitAll }
}
