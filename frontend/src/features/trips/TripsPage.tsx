import { Luggage01Icon, Message01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Link } from "react-router"

import { appRoutes } from "@/config/appRoutes"
import { PageHeader } from "@/components/common/AppShell"
import { BlockUI } from "@/components/common/BlockUI"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { TripCard } from "@/features/trips/components/TripCard"
import { TripListSkeleton } from "@/features/trips/components/TripCardSkeleton"
import { useTrips } from "@/features/trips/hooks/useTrips"

/**
 * Every plan this account has saved.
 *
 * The empty state points at chat and offers nothing else, because there is no
 * other way to make a trip: `POST /trips` exists but has no UI, so the
 * approval-gated `save_trip` is the single path a plan takes into existence.
 * That is the durable-state story the screen is here to show.
 *
 * The scroll container is this page's own — the shell is a bounded-height
 * column and hands its overflow downward (conventions §14.1), and every scroll
 * container this project owns carries the same four scrollbar utilities
 * (§14.1.1).
 */
export default function TripsPage() {
  const trips = useTrips()

  return (
    <>
      <PageHeader title="Trips" />

      <div className="min-h-0 flex-1 scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent overflow-y-auto p-4 hover:scrollbar-thumb-muted-foreground/50 sm:p-6">
        <BlockUI
          query={trips}
          skeleton={<TripListSkeleton />}
          empty={
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <HugeiconsIcon icon={Luggage01Icon} aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No trips yet</EmptyTitle>
                <EmptyDescription>
                  Saved itineraries show up here. Ask Itinera to plan one, then
                  approve it when it offers to save.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button render={<Link to={appRoutes.chat} />}>
                  <HugeiconsIcon
                    icon={Message01Icon}
                    data-icon="inline-start"
                    aria-hidden="true"
                  />
                  Plan a trip
                </Button>
              </EmptyContent>
            </Empty>
          }
        >
          {(data) => (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {data.map((trip) => (
                <TripCard key={trip.id} trip={trip} />
              ))}
            </div>
          )}
        </BlockUI>
      </div>
    </>
  )
}
