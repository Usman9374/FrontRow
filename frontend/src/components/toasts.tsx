import { toast as sonner } from 'sonner'
import { Icon } from './Icon'

/** App toasts: success / error / info, in token colors. */
export const toast = {
  ok: (title: string, description?: string) =>
    sonner.success(title, {
      description,
      icon: <Icon name="check" size={18} className="text-ok" />,
    }),
  err: (title: string, description?: string) =>
    sonner.error(title, {
      description,
      icon: <Icon name="alert" size={18} className="text-err" />,
    }),
  info: (title: string, description?: string) =>
    sonner(title, { description, icon: <Icon name="sparkle" size={18} className="text-brand" /> }),
}
