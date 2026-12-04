import type { StudioEvent } from '@/api/schemas'
import { Badge } from '@/components/Badge'

/** Event status as organizers see it. A rejected event is a DRAFT with a reason. */
export function StatusBadge({ event }: { event: Pick<StudioEvent, 'status' | 'rejectReason'> }) {
  if (event.status === 'DRAFT' && event.rejectReason)
    return (
      <Badge tone="err" dot>
        Changes requested
      </Badge>
    )
  const map = {
    DRAFT: ['neutral', 'Draft'],
    PENDING: ['warn', 'Pending approval'],
    PUBLISHED: ['ok', 'On sale'],
    COMPLETED: ['neutral', 'Completed'],
    CANCELLED: ['err', 'Cancelled'],
  } as const
  const [tone, label] = map[event.status]
  return (
    <Badge tone={tone} dot>
      {label}
    </Badge>
  )
}
