import { Toaster as SonnerToaster } from 'sonner'
import { useSettings } from '@/features/settings/settings'

export function Toaster() {
  const theme = useSettings((s) => s.theme)
  return (
    <SonnerToaster
      theme={theme}
      position="top-center"
      offset={72}
      gap={10}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-[min(92vw,380px)] items-start gap-3 rounded-2xl border border-line bg-surface p-4 text-sm text-ink shadow-3',
          title: 'font-medium',
          description: 'mt-0.5 text-ink-dim',
          icon: 'mt-0.5',
        },
      }}
    />
  )
}
