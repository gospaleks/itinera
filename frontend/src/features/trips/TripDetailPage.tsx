import { lazy, Suspense, useState } from "react"
import { Delete02Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons"
import { useParams } from "react-router"

import { MAPBOX_TOKEN } from "@/config/env"
import { useIsMobile } from "@/hooks/use-mobile"
import { PageHeader } from "@/components/common/AppShell"
import { BlockUI } from "@/components/common/BlockUI"
import { ConfirmationDialog } from "@/components/common/ConfirmationDialog"
import { IconButton } from "@/components/common/IconButton"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import { Skeleton } from "@/components/ui/skeleton"
import type { Trip } from "@/features/trips/api/schemas"
import { EditTripDialog } from "@/features/trips/components/EditTripDialog"
import { Itinerary } from "@/features/trips/components/Itinerary"
import { TripBookings } from "@/features/trips/components/TripBookings"
import { TripStatusBadge } from "@/features/trips/components/TripStatusBadge"
import { useDeleteTrip } from "@/features/trips/hooks/useDeleteTrip"
import { useTrip } from "@/features/trips/hooks/useTrip"

/**
 * The map is the only part of this application that loads `mapbox-gl`, and it is
 * by far the largest thing on the page. Splitting it here keeps it out of every
 * route that is not a trip — including the chat chunk, which is the one people
 * actually open.
 */
const TripMap = lazy(async () => ({
  default: (await import("@/features/trips/components/TripMap")).TripMap,
}))

/**
 * One saved plan: its schedule on the left, its geography on the right.
 *
 * ## The two panes are one piece of state, and there are two of them
 *
 * `selectedDay` is sticky and comes from a click: it flies the map to that day's
 * stops and stays until another day is chosen or the same one is chosen again.
 * `hoveredDay` is transient and only highlights. They live here because both
 * panes read and write both — hovering a pin lights its day in the timeline just
 * as hovering the day lights its pins.
 *
 * Splitting them is what makes selection legible. A single hover-driven state
 * cannot say "this day is the one I am looking at" once the pointer has moved
 * away, which is exactly when the user needs it to.
 */
export default function TripDetailPage() {
  const { tripId } = useParams<{ tripId: string }>()
  const trip = useTrip(tripId)

  return (
    <>
      <PageHeader
        title={trip.data?.title ?? "Trip"}
        actions={trip.data ? <TripActions trip={trip.data} /> : undefined}
      />

      <div className="min-h-0 flex-1 overflow-hidden">
        <BlockUI query={trip} skeleton={<TripDetailSkeleton />}>
          {(data) => <TripPanes trip={data} />}
        </BlockUI>
      </div>
    </>
  )
}

function TripPanes({ trip }: { trip: Trip }) {
  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  const [hoveredDay, setHoveredDay] = useState<number | null>(null)
  const isMobile = useIsMobile()

  // No token means no map pane at all and a single column — never a failure
  // (conventions §5). `VITE_MAPBOX_TOKEN` is optional configuration.
  const hasMap = MAPBOX_TOKEN !== undefined

  const timeline = (
    <div className="size-full scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent overflow-y-auto p-4 hover:scrollbar-thumb-muted-foreground/50 sm:p-6">
      {/* Left-aligned rather than centred: the pane is already narrow and its
          width is the reader's to set, so centring would put the schedule
          somewhere different every time the split moved. */}
      <div className="max-w-2xl">
        {/* Above the plan, because a booking applies to the whole trip rather
            than to one of its days — see the component's own note. It renders
            nothing when this trip has none, which is most of them. */}
        <TripBookings tripId={trip.id} />

        <Itinerary
          itinerary={trip.itinerary}
          selectedDay={selectedDay}
          hoveredDay={hoveredDay}
          onSelectDay={setSelectedDay}
          onHoverDay={setHoveredDay}
        />
      </div>
    </div>
  )

  const map = (
    <Suspense fallback={<Skeleton className="size-full rounded-none" />}>
      <TripMap
        itinerary={trip.itinerary}
        selectedDay={selectedDay}
        hoveredDay={hoveredDay}
        onSelectDay={setSelectedDay}
        onHoverDay={setHoveredDay}
      />
    </Suspense>
  )

  if (!hasMap) return timeline

  // Below the breakpoint the two panes stack and the split is not draggable:
  // a drag handle needs two dimensions worth of room to be worth anything, and
  // on a phone the map is a fixed band under the schedule rather than a peer.
  if (isMobile) {
    return (
      <div className="size-full scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent overflow-y-auto hover:scrollbar-thumb-muted-foreground/50">
        <div className="p-4">
          <Itinerary
            itinerary={trip.itinerary}
            selectedDay={selectedDay}
            hoveredDay={hoveredDay}
            onSelectDay={setSelectedDay}
            onHoverDay={setHoveredDay}
          />
        </div>
        <div className="h-80 border-t">{map}</div>
      </div>
    )
  }

  return (
    <ResizablePanelGroup orientation="horizontal">
      {/* Sizes are STRINGS on purpose: react-resizable-panels v4 reads a number
          as pixels and a string as a percentage, so `defaultSize={58}` would be
          fifty-eight pixels of itinerary. */}
      <ResizablePanel defaultSize="58" minSize="30">
        {timeline}
      </ResizablePanel>

      <ResizableHandle withHandle />

      <ResizablePanel defaultSize="42" minSize="25">
        {map}
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}

function TripActions({ trip }: { trip: Trip }) {
  const [editing, setEditing] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const remove = useDeleteTrip()

  return (
    <>
      <TripStatusBadge status={trip.status} />

      <IconButton
        icon={PencilEdit02Icon}
        label="Edit trip"
        onClick={() => {
          setEditing(true)
        }}
      />

      <IconButton
        icon={Delete02Icon}
        label="Delete trip"
        onClick={() => {
          setConfirmingDelete(true)
        }}
      />

      <EditTripDialog trip={trip} open={editing} onOpenChange={setEditing} />

      <ConfirmationDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        variant="destructive"
        title="Delete trip"
        description="The whole itinerary goes with it — every day, every stop. Nothing is archived and this cannot be undone."
        confirmLabel="Delete trip"
        isPending={remove.isPending}
        onConfirm={() => {
          remove.mutate(trip.id)
        }}
      />
    </>
  )
}

function TripDetailSkeleton() {
  return (
    <div className="flex max-w-2xl flex-col gap-6 p-4 sm:p-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-3 w-64" />
      </div>

      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="flex gap-3 pl-11">
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  )
}
