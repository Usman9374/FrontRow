import type { Category } from '@/api/schemas'
import type { IconName } from './Icon'

export const CATEGORY: Record<Category, { label: string; icon: IconName }> = {
  cricket: { label: 'Cricket', icon: 'stadium' },
  football: { label: 'Football', icon: 'stadium' },
  concert: { label: 'Concert', icon: 'sparkle' },
  theatre: { label: 'Theatre', icon: 'eye' },
  festival: { label: 'Festival', icon: 'sun' },
  comedy: { label: 'Comedy', icon: 'user' },
  talk: { label: 'Talk', icon: 'chart' },
}
