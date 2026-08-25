import { describe, expect, it } from "vitest"

import { isActive, type BookingSummary } from "@/features/bookings/api/schemas"
import { holdRemaining, lapsedHolds } from "@/features/bookings/lib/hold"

/**
 * The bookings page's decisions, as pure functions.
 *
 * What is worth a spec here is what a browser cannot show cheaply: a hold
 * seconds from its deadline, one already past it, and one an hour out are three
 * arguments rather than three waits. The rendering — the countdown's accent, the
 * grouping headings, the cancel dialog — is a person's, through the browser pass
 * (§12.1).
 *
 * The clock is a **parameter** throughout, which is the same discipline the
 * backend's expiry rule keeps and for the same reason: a test that had to wait
 * fifteen minutes would not be written, and one that faked a global clock would
 * be testing the fake.
 */

const NOW = Date.parse("2026-09-01T10:00:00.000Z")

function booking(overrides: Partial<BookingSummary> = {}): BookingSummary {
  return {
    id: "0199c0de-0000-7000-8000-000000000001",
    tripId: null,
    optionId: "stay_lisbon_01",
    status: "confirmed",
    checkIn: "2026-10-10",
    nights: 3,
    guests: 2,
    total: 81,
    currency: "EUR",
    expiresAt: null,
    createdAt: "2026-09-01T09:00:00.000Z",
    updatedAt: "2026-09-01T09:00:00.000Z",
    optionName: "Backpackers Hostel",
    optionKind: "hostel",
    optionNeighbourhood: "Baixa",
    optionDestination: "Lisbon",
    ...overrides,
  }
}

/** `NOW` plus a number of minutes, as the ISO string the wire carries. */
const inMinutes = (minutes: number) =>
  new Date(NOW + minutes * 60_000).toISOString()

describe("holdRemaining", () => {
  it("says nothing for a booking that never had a deadline", () => {
    expect(holdRemaining(null, NOW)).toEqual({
      ms: 0,
      lapsed: false,
      label: "",
    })
  })

  /**
   * **Not `lapsed`.** Saying "expired" because a string could not be parsed
   * would be the client deciding something only the server may decide — the
   * same rule the countdown follows when it refetches rather than relabelling.
   */
  it("does not call an unreadable timestamp expired", () => {
    expect(holdRemaining("not a date", NOW)).toEqual({
      ms: 0,
      lapsed: false,
      label: "",
    })
  })

  it("counts a live hold down in minutes", () => {
    expect(holdRemaining(inMinutes(12), NOW).label).toBe("12 min")
  })

  /**
   * **Rounded up, never down.** Fifty seconds left reading "0 min" would look
   * expired while the hold is still live and still confirmable, and this is the
   * one number on the page a traveller might act on.
   */
  it("switches to seconds under a minute, and rounds up", () => {
    expect(holdRemaining(new Date(NOW + 50_000).toISOString(), NOW).label).toBe(
      "50 sec"
    )
    expect(holdRemaining(new Date(NOW + 61_000).toISOString(), NOW).label).toBe(
      "2 min"
    )
  })

  it("spells an hour out rather than showing ninety minutes", () => {
    expect(holdRemaining(inMinutes(65), NOW).label).toBe("1 hr 5 min")
    expect(holdRemaining(inMinutes(60), NOW).label).toBe("1 hr")
  })

  it("is lapsed the moment the deadline passes, with nothing to show", () => {
    const atDeadline = holdRemaining(new Date(NOW).toISOString(), NOW)

    expect(atDeadline.lapsed).toBe(true)
    expect(atDeadline.label).toBe("")
    expect(holdRemaining(inMinutes(-1), NOW).lapsed).toBe(true)
  })
})

describe("lapsedHolds", () => {
  /**
   * What the page asks in order to decide whether to **refetch**. It exists so
   * the client can notice a deadline pass without deciding what it means: the
   * status a row then shows is whatever the server says on the next read, since
   * expiry is settled as the server answers.
   */
  it("finds a hold whose deadline has passed", () => {
    const stale = booking({
      id: "stale",
      status: "held",
      expiresAt: inMinutes(-1),
    })

    expect(lapsedHolds([booking(), stale], NOW).map((b) => b.id)).toEqual([
      "stale",
    ])
  })

  it("leaves a live hold alone", () => {
    const live = booking({ status: "held", expiresAt: inMinutes(3) })

    expect(lapsedHolds([live], NOW)).toEqual([])
  })

  /**
   * Only a `held` row can lapse. A booking the server has already settled is
   * not asked about again — otherwise every expired row would invalidate the
   * list forever, on every tick.
   */
  it("never re-reports a row the server has already settled", () => {
    const already = booking({ status: "expired", expiresAt: inMinutes(-30) })
    const cancelled = booking({ status: "cancelled", expiresAt: null })

    expect(lapsedHolds([already, cancelled], NOW)).toEqual([])
  })
})

describe("isActive", () => {
  /**
   * The grouping encodes something true — one group is a trip ahead, the other
   * is history — rather than decorating a flat list.
   */
  it.each([
    ["held", true],
    ["confirmed", true],
    ["expired", false],
    ["cancelled", false],
  ])("puts %s in the %s group", (status, active) => {
    expect(isActive(booking({ status }))).toBe(active)
  })

  /**
   * `status` is a plain string on the schema on purpose, so a fifth one added
   * server-side lists rather than blanking the page. It falls to "past", which
   * is the safe side: an unknown state is not announced as something to act on.
   */
  it("treats a status it has never seen as past", () => {
    expect(isActive(booking({ status: "refunded" }))).toBe(false)
  })
})
