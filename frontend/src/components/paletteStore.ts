import { create } from 'zustand'

/** Open state for the Cmd/Ctrl+K palette, so any button can open it. */
export const useCommandPalette = create<{ open: boolean; setOpen: (o: boolean) => void }>(
  (set) => ({ open: false, setOpen: (open) => set({ open }) }),
)

export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
