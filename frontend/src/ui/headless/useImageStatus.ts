import { useCallback, useState } from 'react'

export type ImageStatus = 'loading' | 'loaded' | 'error'

/**
 * Tracks one <img>: loading → loaded | error. A ref callback catches images that were
 * already in the cache (complete before React attached onLoad).
 */
export function useImageStatus(src: string | null | undefined) {
  const [state, setState] = useState<{ src: typeof src; status: ImageStatus }>({
    src,
    status: src ? 'loading' : 'error',
  })
  // A new src restarts the cycle (derived state, no effect needed).
  if (state.src !== src) setState({ src, status: src ? 'loading' : 'error' })

  const ref = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth > 0) setState((s) => ({ ...s, status: 'loaded' }))
  }, [])
  return {
    status: state.status,
    imgProps: {
      ref,
      onLoad: () => setState((s) => ({ ...s, status: 'loaded' })),
      onError: () => setState((s) => ({ ...s, status: 'error' })),
    },
  }
}
