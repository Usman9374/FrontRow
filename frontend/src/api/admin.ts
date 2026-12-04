import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from './client'
import { qs } from './qs'
import {
  AdminStats,
  AdminUser,
  AdminUserList,
  AuditList,
  StudioEvent,
  StudioEventList,
  type AdminUserPatch,
} from './schemas'
import { useInvalidateEvents } from './studio'

export interface AuditQuery {
  clientRequestId?: string
  action?: string
  q?: string
  limit?: number
}

export const adminApi = {
  stats: (signal?: AbortSignal) => apiFetch('/admin/stats', AdminStats, { signal }),
  users: (q: { q?: string; role?: string }, signal?: AbortSignal) =>
    apiFetch(`/admin/users${qs(q)}`, AdminUserList, { signal }),
  patchUser: (id: number, body: AdminUserPatch) =>
    apiFetch(`/admin/users/${id}`, AdminUser, { method: 'PATCH', body }),
  events: (status: string, signal?: AbortSignal) =>
    apiFetch(`/admin/events${qs({ status })}`, StudioEventList, { signal }),
  approve: (id: number) => apiFetch(`/admin/events/${id}/approve`, StudioEvent, { method: 'POST' }),
  reject: (id: number, reason: string) =>
    apiFetch(`/admin/events/${id}/reject`, StudioEvent, { method: 'POST', body: { reason } }),
  audit: (q: AuditQuery, signal?: AbortSignal) =>
    apiFetch(`/admin/audit${qs(q)}`, AuditList, { signal }),
}

export const useAdminStats = () =>
  useQuery({ queryKey: ['admin', 'stats'], queryFn: ({ signal }) => adminApi.stats(signal) })

export const useAdminUsers = (q: { q?: string; role?: string }) =>
  useQuery({
    queryKey: ['admin', 'users', q],
    queryFn: ({ signal }) => adminApi.users(q, signal),
    placeholderData: keepPreviousData,
  })

export function usePatchUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: AdminUserPatch }) =>
      adminApi.patchUser(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  })
}

export const useAdminEvents = (status = 'PENDING') =>
  useQuery({
    queryKey: ['admin', 'events', status],
    queryFn: ({ signal }) => adminApi.events(status, signal),
  })

export function useReviewEvent() {
  const invalidate = useInvalidateEvents()
  return useMutation({
    mutationFn: ({ id, approve, reason }: { id: number; approve: boolean; reason?: string }) =>
      approve ? adminApi.approve(id) : adminApi.reject(id, reason ?? ''),
    onSuccess: invalidate,
  })
}

export const useAudit = (q: AuditQuery) =>
  useQuery({
    queryKey: ['admin', 'audit', q],
    queryFn: ({ signal }) => adminApi.audit(q, signal),
    placeholderData: keepPreviousData,
  })
