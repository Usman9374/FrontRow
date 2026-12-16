import { useCallback, type KeyboardEvent } from 'react'

/**
 * Arrow-key navigation across a row of buttons (WAI-ARIA roving focus). Returns a keydown
 * handler for the container; items are found by `[data-roving]`.
 */
export function useRovingFocus(onMove?: (index: number) => void) {
  return useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
      if (!keys.includes(e.key)) return
      const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-roving]')]
      const current = items.indexOf(document.activeElement as HTMLElement)
      let next = current
      if (e.key === 'ArrowLeft') next = Math.max(0, current - 1)
      if (e.key === 'ArrowRight') next = Math.min(items.length - 1, current + 1)
      if (e.key === 'Home') next = 0
      if (e.key === 'End') next = items.length - 1
      if (next === current || next < 0) return
      e.preventDefault()
      items[next].focus()
      items[next].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
      onMove?.(next)
    },
    [onMove],
  )
}
