import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from './client'
import { GateEventList, ScanList, ScanResponse } from './schemas'

export const gateApi = {
  events: (signal?: AbortSignal) => apiFetch('/gate/events', GateEventList, { signal }),
  scans: (eventId: number, signal?: AbortSignal) =>
    apiFetch(`/gate/scans?eventId=${eventId}`, ScanList, { signal }),
  scan: (eventId: number, ticketCode: string) =>
    apiFetch('/gate/scan', ScanResponse, { method: 'POST', body: { eventId, ticketCode } }),
}

export const useGateEvents = () =>
  useQuery({ queryKey: ['gate', 'events'], queryFn: ({ signal }) => gateApi.events(signal) })

export const useRecentScans = (eventId: number | null) =>
  useQuery({
    queryKey: ['gate', 'scans', eventId],
    queryFn: ({ signal }) => gateApi.scans(eventId!, signal),
    enabled: eventId !== null,
  })

export function useScan(eventId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (code: string) => gateApi.scan(eventId, code),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['gate'] })
      void qc.invalidateQueries({ queryKey: ['studio'] })
      void qc.invalidateQueries({ queryKey: ['tickets'] })
    },
  })
}
