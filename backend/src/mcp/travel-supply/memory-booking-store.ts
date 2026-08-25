import { randomUUID } from 'node:crypto';

import type { BookingStore } from './booking-store';
import type { SupplyReservation } from './supply-source';
import { BOOKING_LIST_LIMIT } from './travel-supply.constants';

/**
 * The demo binding of {@link BookingStore}: a `Map`, for the life of one
 * process.
 *
 * **This is the stdio path's store, and it is what makes the second server's
 * booking surface real rather than advertised.** `travel-profile` demonstrates
 * a write over MCP with `update_preferences` against `DEMO_PROFILE`; this is the
 * same move for `create_booking`, and it is what lets
 * `npm run verify:supply-server` prove that a write goes through **ungated** on
 * a second server — the pair of evidence §4.6.39 keeps for the finding that
 * `requireApproval` is unread by `tools/call`.
 *
 * **It ignores the caller entirely**, exactly as `createDemoProfileSource` does,
 * and for the same reason: over stdio there is no caller. `@mastra/mcp` builds a
 * **fresh** `RequestContext` from the transport's `extra` for every call
 * (`dist/index.js:36511`), so `MASTRA_RESOURCE_ID_KEY` is structurally
 * unreachable there. Every method therefore takes `userId` and every method
 * discards it. That is not a shortcut to be tidied up later — it is what the
 * parameter list is *for*: stage 4's `createUserBookingStore` honours the same
 * signature against the `bookings` table, where the id is a real one from a
 * verified JWT, and neither the tools nor the source change between them.
 *
 * **`randomUUID`, not a random string.** `supply-boundaries.spec.ts` forbids
 * `Math.random` anywhere under this directory, because the catalogue's
 * determinism is the thesis claim that separates this simulation from a mock. A
 * booking id is not part of that claim — nothing reproduces one — but the static
 * rule does not know that, and weakening the rule to make one file convenient is
 * how a rule stops meaning anything.
 *
 * The wall-clock rule is narrower and this file is outside it: it applies to
 * `simulation/` only. Time still arrives as a parameter here, because expiry
 * evaluated against `new Date()` could not be frozen by a spec and could not be
 * ported into stage 4's `SELECT … FOR UPDATE`.
 */
export function createMemoryBookingStore(): BookingStore {
  /** Insertion-ordered, which is what makes "newest first" a `reverse()`. */
  const rows = new Map<string, SupplyReservation>();

  /**
   * The lazy expiry, and the single place it happens.
   *
   * Called on every read path — `read`, `list` and `findActiveHold` — so a
   * lapsed hold cannot be observed as live through any of them. It **writes the
   * transition back** rather than merely reporting it, so the row a later call
   * sees agrees with the row this one described; a pure function here would let
   * two reads at the same instant disagree if one of them re-checked and the
   * other did not.
   *
   * Only a `held` row can lapse. A confirmed booking has no `expiresAt` at all,
   * and re-expiring an already-`expired` row would move nothing.
   */
  function settle(row: SupplyReservation, now: Date): SupplyReservation {
    if (row.status !== 'held' || row.expiresAt === null) {
      return row;
    }

    if (Date.parse(row.expiresAt) > now.getTime()) {
      return row;
    }

    const expired: SupplyReservation = { ...row, status: 'expired' };

    rows.set(expired.id, expired);

    return expired;
  }

  return {
    create(
      _userId: string | undefined,
      reservation: Omit<SupplyReservation, 'id'>,
    ): Promise<SupplyReservation | null> {
      // `tripId` is forced to `null` rather than carried, and that is the
      // honest answer here rather than a loss: this binding has no caller, so
      // it has no trips and no way to prove one belongs to anybody. The user
      // binding is where a link can mean something.
      const stored: SupplyReservation = {
        ...reservation,
        id: randomUUID(),
        tripId: null,
      };

      rows.set(stored.id, stored);

      return Promise.resolve(stored);
    },

    findActiveHold(
      _userId: string | undefined,
      optionId: string,
      now: Date,
    ): Promise<SupplyReservation | null> {
      for (const row of rows.values()) {
        if (row.option.id !== optionId) {
          continue;
        }

        // Settled *before* the status is read, or a lapsed hold would be
        // confirmed at a price it no longer holds.
        const current = settle(row, now);

        if (current.status === 'held') {
          return Promise.resolve(current);
        }
      }

      return Promise.resolve(null);
    },

    confirm(
      _userId: string | undefined,
      id: string,
      now: Date,
    ): Promise<SupplyReservation | null> {
      const row = rows.get(id);

      if (!row) {
        return Promise.resolve(null);
      }

      const current = settle(row, now);

      // A lapsed hold is not silently confirmed. The caller turns this `null`
      // into `ok: false, reason: 'hold_expired'`, which is a sentence the agent
      // can say; confirming it would book at a price that has moved.
      if (current.status !== 'held') {
        return Promise.resolve(null);
      }

      // `expiresAt` is cleared, because a confirmed booking does not lapse. The
      // interface says as much and stage 4's column is nullable for this reason.
      const confirmed: SupplyReservation = {
        ...current,
        status: 'confirmed',
        expiresAt: null,
      };

      rows.set(confirmed.id, confirmed);

      return Promise.resolve(confirmed);
    },

    list(_userId: string | undefined, now: Date): Promise<SupplyReservation[]> {
      const settled = [...rows.values()]
        .map((row) => settle(row, now))
        .reverse()
        .slice(0, BOOKING_LIST_LIMIT);

      return Promise.resolve(settled);
    },

    read(
      _userId: string | undefined,
      id: string,
      now: Date,
    ): Promise<SupplyReservation | null> {
      const row = rows.get(id);

      return Promise.resolve(row ? settle(row, now) : null);
    },
  };
}
