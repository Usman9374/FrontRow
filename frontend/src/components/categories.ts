import type { Category } from '@/api/schemas'
import type { IconName } from './Icon'

/** Label, icon, a cover photo for the category tiles, and a folder-tab color (light pastels). */
export const CATEGORY: Record<
  Category,
  { label: string; icon: IconName; cover: string; tab: string }
> = {
  concert: { label: 'Concerts', icon: 'music', cover: 'atif-aslam', tab: '#d6e0e2' },
  cricket: { label: 'Cricket', icon: 'bat', cover: 'qalandars-kings', tab: '#dfe5da' },
  nightlife: { label: 'Nightlife', icon: 'disc', cover: 'neon-bazaar', tab: '#e6e2d3' },
  festival: { label: 'Festivals', icon: 'sun', cover: 'music-meet', tab: '#ece3d6' },
  theatre: { label: 'Theatre', icon: 'masks', cover: 'mughal-e-azam', tab: '#e5dcd5' },
  comedy: { label: 'Comedy', icon: 'mic', cover: 'standup-saturday', tab: '#efe6c9' },
  food: { label: 'Food & drink', icon: 'utensils', cover: 'karachi-eat', tab: '#e9dccb' },
  football: { label: 'Football', icon: 'ball', cover: 'lahore-derby', tab: '#d9e2d2' },
  sports: { label: 'Sports', icon: 'flame', cover: 'basketball-finals', tab: '#d3dde6' },
  tech: { label: 'Tech', icon: 'laptop', cover: 'devfest', tab: '#dcdfe6' },
  talk: { label: 'Talks', icon: 'chart', cover: 'founders-fireside', tab: '#d9ded4' },
  art: { label: 'Art', icon: 'brush', cover: 'biennale', tab: '#e6dbe0' },
  workshop: { label: 'Workshops', icon: 'tool', cover: 'pottery', tab: '#e3ddd0' },
  campus: { label: 'Campus', icon: 'cap', cover: 'spring-fest', tab: '#d2e1df' },
}

export const CATEGORY_ORDER = Object.keys(CATEGORY) as Category[]

export const photo = (slug: string) => `/images/events/${slug}.jpg`
export const thumb = (slug: string) => `/images/thumbs/${slug}.jpg`

/** The small version of a seeded event photo; uploaded posters (data URLs) pass through. */
export const thumbOf = (url: string | null | undefined) =>
  url?.startsWith('/images/events/') ? url.replace('/images/events/', '/images/thumbs/') : url
