import { Badge } from "@/components/ui/badge"
import {
  TRIP_STATUS_LABELS,
  type TripStatus,
} from "@/features/trips/api/schemas"

/**
 * A trip's status, as a `Badge`.
 *
 * Variants are semantic and nothing else — no raw colour, so dark mode needs no
 * override. The mapping reads as a life cycle rather than a palette: a draft is
 * quiet, a planned trip is the one the badge is really for, a finished one
 * recedes again, and an archived one is only outlined.
 */
const STATUS_VARIANTS: Record<
  TripStatus,
  "default" | "secondary" | "outline" | "ghost"
> = {
  draft: "ghost",
  planned: "default",
  completed: "secondary",
  archived: "outline",
}

export function TripStatusBadge({ status }: { status: TripStatus }) {
  return (
    <Badge variant={STATUS_VARIANTS[status]}>
      {TRIP_STATUS_LABELS[status]}
    </Badge>
  )
}
