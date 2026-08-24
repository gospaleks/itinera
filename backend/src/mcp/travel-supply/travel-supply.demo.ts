import type { BookingStore } from './booking-store';
import { createMemoryBookingStore } from './memory-booking-store';
import { createSimulatedSupplySource } from './simulated-supply-source';
import type { SupplySource } from './supply-source';
import { DEMO_SUPPLY_SEED } from './travel-supply.constants';

/**
 * The demo binding: a seeded catalogue and an in-memory booking store, wired to
 * each other.
 *
 * **Thinner than `travel-profile.demo.ts`, and the difference is the point.**
 * That file has to *invent* a traveller, because a profile is per-user and the
 * stdio process has no user. A catalogue is not per-user, so there is nothing to
 * invent here: the demo source is the same seeded catalogue the agent gets, at
 * the same default seed. What this file actually supplies is the half that *is*
 * per-user — the booking store — and the guarantee that the one behind
 * `create_booking` and the one behind `supply://bookings/` are the same object.
 * Getting that wrong would advertise an empty booking list beside a working
 * write, and nothing would fail.
 *
 * Its existence as a separate file is also load-bearing for the static guard:
 * `stdio-entrypoints.spec.ts` asserts this module is in the entry point's import
 * closure and that no service, repository or database module is. A demo binding
 * inlined into the script would leave that assertion with nothing to name.
 */
export interface DemoSupplyBinding {
  source: SupplySource;
  bookings: BookingStore;
}

/**
 * A fresh catalogue and a fresh store.
 *
 * A **factory**, not a module constant, for the reason `createDemoProfileSource`
 * is one: writes are kept for the life of the object, so two specs sharing one
 * would see each other's bookings and fail in whichever order they happened to
 * run.
 */
export function createDemoSupplyBinding(): DemoSupplyBinding {
  const bookings = createMemoryBookingStore();

  return {
    source: createSimulatedSupplySource({
      seed: DEMO_SUPPLY_SEED,
      bookingStore: bookings,
    }),
    bookings,
  };
}
