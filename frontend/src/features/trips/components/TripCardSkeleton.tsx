import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The trip card's shape, held while the list loads.
 *
 * A skeleton rather than a spinner because the shape of the result is known and
 * the layout must not jump (conventions §13.1, which names a trip card as the
 * example). It mirrors `TripCard`'s rows one for one, so the swap is invisible.
 */
export function TripCardSkeleton() {
  return (
    <Card size="sm" className="gap-3">
      <CardHeader className="gap-2">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-3 w-1/3" />
      </CardHeader>

      <CardContent>
        <Skeleton className="h-3 w-1/2" />
      </CardContent>

      <CardFooter className="flex items-center gap-2">
        <Skeleton className="h-5 w-16 rounded-4xl" />
        <Skeleton className="h-3 w-12" />
      </CardFooter>
    </Card>
  )
}

/** The grid `BlockUI` holds while `useTrips` is pending. */
export function TripListSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, index) => (
        <TripCardSkeleton key={index} />
      ))}
    </div>
  )
}
