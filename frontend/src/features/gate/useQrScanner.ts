// Camera QR scanning: BarcodeDetector where the browser has it (Chrome, Edge, Android),
// otherwise frames are drawn to a canvas and decoded with jsQR (loaded only when needed).

import { useCallback, useEffect, useRef, useState } from 'react'

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> }
type DetectorCtor = new (opts: { formats: string[] }) => Detector

export type CameraState = 'off' | 'starting' | 'on' | 'denied' | 'unavailable'

/** Same code again within this window is ignored, so one held-up ticket isn't scanned twice. */
const REPEAT_MS = 3000

export function useQrScanner(onCode: (code: string) => void) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<CameraState>('off')
  const stream = useRef<MediaStream | null>(null)
  const last = useRef<{ code: string; at: number } | null>(null)
  const cb = useRef(onCode)
  useEffect(() => {
    cb.current = onCode
  }, [onCode])

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    setState((s) => (s === 'on' || s === 'starting' ? 'off' : s))
  }, [])

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setState('unavailable')
    setState('starting')
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      })
      const v = videoRef.current
      if (v) {
        v.srcObject = stream.current
        await v.play().catch(() => {})
      }
      setState('on')
    } catch (e) {
      setState(e instanceof DOMException && e.name === 'NotAllowedError' ? 'denied' : 'unavailable')
    }
  }, [])

  // The decode loop, ~6 frames a second while the camera runs.
  useEffect(() => {
    if (state !== 'on') return
    let alive = true
    let timer = 0
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const Native = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector
    const native = Native ? new Native({ formats: ['qr_code'] }) : null
    const jsqr = native ? null : import('jsqr').then((m) => m.default)

    const tick = async () => {
      const v = videoRef.current
      if (!alive || !v || v.readyState < 2) {
        timer = window.setTimeout(tick, 160)
        return
      }
      let found: string | null = null
      try {
        if (native) found = (await native.detect(v))[0]?.rawValue ?? null
        else if (ctx && jsqr) {
          const w = Math.min(640, v.videoWidth)
          const h = Math.round((v.videoHeight / v.videoWidth) * w)
          canvas.width = w
          canvas.height = h
          ctx.drawImage(v, 0, 0, w, h)
          const decode = await jsqr
          found =
            decode(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })
              ?.data ?? null
        }
      } catch {
        /* a bad frame: try the next one */
      }
      if (found) {
        const now = Date.now()
        if (!last.current || last.current.code !== found || now - last.current.at > REPEAT_MS)
          cb.current(found)
        last.current = { code: found, at: now }
      }
      if (alive) timer = window.setTimeout(tick, 160)
    }
    void tick()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [state])

  useEffect(() => stop, [stop])

  const engine: 'native' | 'jsqr' = 'BarcodeDetector' in window ? 'native' : 'jsqr'
  return { videoRef, state, engine, start, stop }
}
