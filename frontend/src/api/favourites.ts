import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { useSession } from '@/features/auth/session'
import { apiFetch } from './client'
import { Event } from './schemas'

export const Favourites = z.object({ ids: z.array(z.number()), items: z.array(Event) })
export type Favourites = z.infer<typeof Favourites>

export const favouritesApi = {
  list: (signal?: AbortSignal) => apiFetch('/me/favourites', Favourites, { signal }),
  add: (id: number) => apiFetch(`/me/favourites/${id}`, Favourites, { method: 'PUT' }),
  remove: (id: number) => apiFetch(`/me/favourites/${id}`, Favourites, { method: 'DELETE' }),
}

const KEY = ['favourites'] as const

/** Only customers have favourites; for everyone else this stays idle. */
export function useFavourites() {
  const user = useSession((s) => s.user)
  return useQuery({
    queryKey: [...KEY, user?.id],
    queryFn: ({ signal }) => favouritesApi.list(signal),
    enabled: user?.role === 'CUSTOMER',
    staleTime: 60_000,
  })
}

/** Toggle with an optimistic update: the heart fills at once and rolls back on error. */
export function useToggleFavourite() {
  const qc = useQueryClient()
  const userId = useSession((s) => s.user?.id)
  const key = [...KEY, userId]
  return useMutation({
    mutationFn: ({ id, on }: { id: number; on: boolean }) =>
      on ? favouritesApi.add(id) : favouritesApi.remove(id),
    onMutate: async ({ id, on }) => {
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<Favourites>(key)
      if (prev)
        qc.setQueryData<Favourites>(key, {
          ids: on ? [...prev.ids, id] : prev.ids.filter((x) => x !== id),
          items: on ? prev.items : prev.items.filter((e) => e.id !== id),
        })
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev)
    },
    onSuccess: (data) => qc.setQueryData(key, data),
  })
}
