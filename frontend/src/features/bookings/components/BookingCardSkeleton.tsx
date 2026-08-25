import { cn } from "@/lib/utils"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The booking card's shape, held while the list loads.
 *
 * A skeleton rather than a spinner because the result's shape is known and the
 * layout must not jump (§13.1). What that means here is stronger than "a few
 * grey bars": `BookingCard` is three bands separated by real rules, and the
 * middle one — the stay span — is the card's structure rather than its content.
 *
 * So **everything that does not depend on the data is drawn for real**: the
 * card's ring, the two rules around the span panel, its tinted ground, and the
 * dot–rule–dot between the two ends. Those are identical for every booking, so
 * a placeholder in their place would be less accurate, not more. Only the parts
 * that differ per row — the name, the place, the two dates, the counts and the
 * total — are `Skeleton`, and each is sized to the line box it stands in.
 *
 * Two things are deliberately absent. The **cancel button** is conditional on
 * status, and reserving space for one that may not arrive is the jump this
 * exists to prevent. The **status slot** is a badge-sized block: a held row
 * shows a countdown there instead, which is wider, but a skeleton that fits the
 * common case and lets the rarer one grow is better than one that reserves the
 * widest possible thing on every row.
 */
export function BookingCardSkeleton() {
  return (
    <Card
      size="sm"
      className="gap-0 overflow-hidden p-0 ring-1 ring-foreground/10"
    >
      {/* ── who and what state ─────────────────────────────────── */}
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
        {/* Sized to the line boxes they stand in, not to eye: the title is
            `text-base` (24 px) over a `mt-0.5` over a `text-sm` place (20 px). */}
        <div className="flex min-w-0 flex-col gap-0.5">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-5 w-28" />
        </div>

        <Skeleton className="h-6 w-20 shrink-0 rounded-md" />
      </div>

      {/* ── the span ──────────────────────────────────────────────
          The panel, its rules and the connector are the card's structure and
          never vary, so they are the real thing. Only the two dates are held. */}
      <div className="flex items-center gap-3 border-y bg-muted/30 px-4 py-3">
        <SpanEndSkeleton />

        <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
          <Skeleton className="h-2.5 w-12" />
          <span className="flex w-full items-center gap-1">
            <span className="size-1 shrink-0 rounded-full bg-border" />
            <span className="h-px min-w-0 flex-1 bg-border" />
            <span className="size-1 shrink-0 rounded-full bg-border" />
          </span>
        </div>

        <SpanEndSkeleton align="end" />
      </div>

      {/* ── the numbers ───────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <Skeleton className="h-5 w-24" />
        {/* The total is `text-lg`, so it is the tallest thing on the row and it
            is what sets the band's height. */}
        <Skeleton className="h-7 w-16 shrink-0" />
      </div>
    </Card>
  )
}

/**
 * One end of the span, held.
 *
 * Mirrors `StayEnd`: an uppercase eyebrow over a date, aligned outward. A
 * top-level component rather than a function inside the card, per
 * `rerender-no-inline-components`.
 */
function SpanEndSkeleton({ align = "start" }: { align?: "start" | "end" }) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-1",
        align === "end" ? "items-end" : "items-start"
      )}
    >
      <Skeleton className="h-3 w-14" />
      <Skeleton className="h-5 w-24" />
    </div>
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
