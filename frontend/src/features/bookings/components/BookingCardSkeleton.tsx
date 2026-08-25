import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The booking card's shape, held while the list loads.
 *
 * A skeleton rather than a spinner because the result's shape is known and the
 * layout must not jump (§13.1). It mirrors `BookingCard`'s rows one for one —
 * including the status slot on the right, which is the widest thing on the row
 * when it holds a countdown.
 */
export function BookingCardSkeleton() {
  return (
    <Card size="sm" className="gap-3">
      <CardHeader className="gap-2">
        <div className="flex items-start justify-between gap-4">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-6 w-28 rounded-md" />
        </div>
        <Skeleton className="h-3 w-1/3" />
      </CardHeader>

      <CardContent className="flex items-center gap-4">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-3 w-16" />
      </CardContent>
    </Card>
  )
}

/** The list `BlockUI` holds while `useBookings` is pending. */
export function BookingListSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: 4 }, (_, index) => (
        <BookingCardSkeleton key={index} />
      ))}
    </div>
  )
}
