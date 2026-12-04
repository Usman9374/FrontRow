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

export const SETTINGS_KEY = 'frontrow.settings'

function apply(theme: Theme, motionOff: boolean) {
  const root = document.documentElement
  root.dataset.theme = theme
  root.dataset.motion = motionOff ? 'off' : 'on'
}

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      theme: 'dark',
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
