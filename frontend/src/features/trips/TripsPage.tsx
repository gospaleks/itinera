import { Luggage01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { PageHeader } from "@/components/common/AppShell"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"

/** Placeholder. Stage 5 builds the card grid, the detail timeline and the map. */
export default function TripsPage() {
  return (
    <>
      <PageHeader title="Trips" />

      <div className="flex flex-1 items-center justify-center p-6">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={Luggage01Icon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No trips yet</EmptyTitle>
            <EmptyDescription>
              Saved itineraries will show up here. Stage 5 adds the trip list,
              the day-by-day timeline and the map.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    </>
  )
}
