// Lenis smooth scrolling, used only on the landing and discover pages (ROADMAP §1).
// Off when motion is reduced; dialogs and drawers keep their own native scrolling.

import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import { useEffect } from 'react'
import { useReducedMotion } from '@/motion/useReducedMotion'

export function useSmoothScroll() {
  const reduced = useReducedMotion()
  useEffect(() => {
    if (reduced) return
    const lenis = new Lenis({
      autoRaf: true,
      lerp: 0.12,
      prevent: (node) => !!node.closest('[role="dialog"], [data-lenis-prevent]'),
    })
    return () => lenis.destroy()
  }, [reduced])
}
