import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'dark' | 'light'

interface SettingsState {
  theme: Theme
  motionOff: boolean
  setTheme: (theme: Theme) => void
  toggleTheme: () => void
  setMotionOff: (off: boolean) => void
}

/** v2: light became the default theme, so earlier saved settings start fresh. */
export const SETTINGS_KEY = 'frontrow.settings.v2'

function apply(theme: Theme, motionOff: boolean) {
  const root = document.documentElement
  root.dataset.theme = theme
  root.dataset.motion = motionOff ? 'off' : 'on'
}

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      theme: 'light',
      motionOff: false,
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
      setMotionOff: (motionOff) => set({ motionOff }),
    }),
    { name: SETTINGS_KEY },
  ),
)

// Keep <html data-theme / data-motion> in sync with the store.
apply(useSettings.getState().theme, useSettings.getState().motionOff)
useSettings.subscribe((s) => apply(s.theme, s.motionOff))
