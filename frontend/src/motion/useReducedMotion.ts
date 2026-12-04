import { useReducedMotion as useOsReducedMotion } from 'motion/react'
import { useSettings } from '@/features/settings/settings'

/** True when the OS asks for reduced motion OR the in-app "Motion off" switch is on. */
export function useReducedMotion(): boolean {
  const os = useOsReducedMotion()
  const off = useSettings((s) => s.motionOff)
  return Boolean(os) || off
}
