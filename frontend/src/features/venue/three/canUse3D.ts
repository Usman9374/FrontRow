// 3D is a treat, not a requirement: no WebGL2 or the in-app Motion off switch skip it and
// go straight to the 2D map. OS reduced motion keeps 3D but drops the camera flights.

import { useSettings } from '@/features/settings/settings'

let webgl2: boolean | null = null

export function hasWebGL2() {
  if (webgl2 === null) {
    try {
      const c = document.createElement('canvas')
      webgl2 = !!c.getContext('webgl2')
    } catch {
      webgl2 = false
    }
  }
  return webgl2
}

export function useCan3D() {
  const off = useSettings((s) => s.motionOff)
  return !off && hasWebGL2()
}
