import type {
  ActivityOption,
  SearchActivitiesInput,
  SearchStaysInput,
  StayOption,
} from './supply.schemas';

/**
 * Where the agent's stays and activities come from.
 *
 * **This interface exists to be replaced.** The repository owner's constraint is
 * that the simulated catalogue is the part most likely to be swapped for a real
 * provider after the defence, so the supply enters the system through exactly
 * one seam and one environment switch, and **nothing outside
 * `src/mcp/travel-supply/` may import the simulation**. A static spec enforces
 * that boundary the way `process-env-boundary.spec.ts` enforces the config one.
 *
 * Two bindings are planned. `createSimulatedSupplySource({ seed })` is stage
 * 1's, and — unlike `travel-profile` — the agent and the stdio entry point may
 * share it, because a catalogue holds no per-user data. ADR-0003's demo/real
 * split applies to `bookings`, which is per-user, and stage 4 puts that behind
 * its own `BookingStore`. The second binding is a real provider, and it does not
 * exist.
 *
 * **It takes no clock**, though this comment promised one until stage 1 built it.
 * `SupplyContext.now` below already carries the current time *per call*, and
 * `travel-supply.tools.ts` already builds it from its own `clock` option — so a
 * constructor clock would be a second source of truth that the context's would
 * overrule anyway, while reading as though it were authoritative.
 *
 * **Off is absence, not a null object.** `SUPPLY_PROVIDER=off` means
 * `TravelAgentDeps.supplySource` is `undefined`, so the tools are never built.
 * A null source would still produce tools, which would still enter the agent's
 * set, ship their JSON Schema to the provider on every turn, and make the prompt
 * claim a capability the deployment does not have — the exact failure
 * `renderToolGuidance` was written to avoid (CLAUDE.md §4.6.13).
 *
 * **No method throws.** The same invariant every tool in this project holds and
 * for the same reason: a tool runs inside a reply that has already begun
 * streaming, where `AllExceptionsFilter` returns early on `headersSent`
 * (CLAUDE.md §4.5.17, §4.5.39), so an escaping exception truncates the
 * traveller's answer and can never become an error envelope. A source that
 * cannot answer returns an empty result or `null`; the tool turns that into
 * `ok: false` with a reason the agent can say out loud.
 */

/**
 * How a supply call is made, as distinct from what it asks for.
 *
 * Present from the first commit rather than added when a real provider needs it,
 * because widening a method signature across two bindings and five tools later
 * is the change nobody wants to make under time pressure (plan 05 risk 9).
 */
export interface SupplyContext {
  /**
   * The clock, injected rather than read.
   *
   * Every date comparison the simulation makes — lead time, a hold's expiry,
   * whether a check-in is in the past — goes through this. `new Date()` inside
   * the simulation would make its specs non-deterministic and a demo
   * unfreezable, which is the opposite of what a *seeded* catalogue is for.
   */
  now: Date;

  /**
   * ISO 4217, upper case. Prices are **quoted** in it, never converted into it;
   * conversion is `convert_currency`'s job and it talks to a real central bank.
   */
  currency: string;

  /**
   * Whatever a real provider needs to authenticate this call.
   *
   * Deliberately opaque and deliberately unused. It is here so that the day a
   * provider needs a per-request token, the signature already carries one — and
   * so that nobody reaches for `process.env` inside a source to avoid changing
   * six call sites.
   */
  credentials?: unknown;
}

/** A place the catalogue knows about. */
export interface SupplyDestination {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
}

/** What `checkAvailability` is asked. */
export interface AvailabilityQuery {
  optionId: string;
  checkIn: string;
  nights: number;
}

/** What a hold or a booking is made against. */
export interface SupplyReservationRequest {
  optionId: string;
  checkIn: string;
  nights: number;
  guests: number;
  /** The trip this belongs to, when the traveller has one open. */
  tripId?: string;
}

/** A hold or a booking as the source reports it back. */
export interface SupplyReservation {
  id: string;
  /**
   * `expired` joined the pair in stage 2, because the lazy expiry needs
   * somewhere to put its answer; **`cancelled` joined in stage 4**, when
   * `DELETE /bookings/{id}` finally gave it a writer. Until then it was
   * deliberately absent — an enum member with no writer is the speculative
   * structure this repository does not build, and the wait is the evidence that
   * the rule is applied rather than merely stated.
   *
   * A hold that has lapsed is **reported as lapsed**, never omitted: a booking
   * that silently disappears from a traveller's list is worse than one that says
   * what happened to it, and the agent has to be able to explain it. The same
   * goes for a cancelled one.
   *
   * The memory binding never produces `cancelled`, because cancelling is a REST
   * concern on the user's own bookings and this interface has no `cancel`. Only
   * the user binding can return it, for a row the traveller cancelled through
   * the API.
   */
  status: 'held' | 'confirmed' | 'expired' | 'cancelled';
  option: StayOption;
  checkIn: string;
  nights: number;
  guests: number;
  total: number;
  currency: string;
  /** When a hold lapses. `null` for a confirmed booking. */
  expiresAt: string | null;
  /**
   * The trip this is filed against, or `null`.
   *
   * On the *request* it is what the traveller asked for; here it is what was
   * actually written, which can differ — an unowned or since-deleted trip drops
   * the link rather than failing the booking. So a caller reads this rather than
   * assuming its request was honoured.
   *
   * Always `null` on the memory binding: the stdio process has no user, and
   * therefore no trips and no way to check whose they are.
   */
  tripId: string | null;
}

export interface SupplySource {
  /**
   * Every destination the catalogue covers.
   *
   * Takes no query: the list is short by construction (~10 in stage 1) and it is
   * what the `supply://destinations` resource serves whole.
   */
  listDestinations(context: SupplyContext): Promise<SupplyDestination[]>;

  /**
   * Stays matching a search, best fit first, at most `MAX_STAY_OPTIONS`.
   *
   * **No caller identity, and that is structural.** A catalogue is not per-user,
   * so there is no argument through which one traveller's search could reach
   * another's data — the same move `list_past_trips` makes with an empty input
   * schema, arrived at from the opposite direction.
   *
   * An empty array is a real answer meaning "nothing matches". The source does
   * not distinguish it from "this destination is unknown"; the tool does, by
   * checking the resolved destination.
   */
  searchStays(
    context: SupplyContext,
    query: SearchStaysInput,
  ): Promise<StayOption[]>;

  /**
   * Activities matching a search, best first.
   *
   * Answered by the catalogue since stage 1; no tool consumes it until stage 2.
   * Declaring the whole interface up front is what makes "the supply is one
   * seam" checkable — a second seam added later for activities would quietly
   * reintroduce the coupling this exists to prevent.
   *
   * Stage 0 typed this `Promise<StayOption[]>` with an inline query object, a
   * placeholder from before either shape existed. Corrected in stage 1 rather
   * than carried into stage 2, where the MCP server advertises it.
   */
  searchActivities(
    context: SupplyContext,
    query: SearchActivitiesInput,
  ): Promise<ActivityOption[]>;

  /**
   * One option re-priced and re-checked, or `null` if it no longer exists.
   *
   * Stage 3 calls this on *resume*: a traveller may have taken a minute to
   * choose, and confirming the option is still what it was beats resuming with a
   * price that has moved.
   */
  checkAvailability(
    context: SupplyContext,
    query: AvailabilityQuery,
  ): Promise<StayOption | null>;

  /**
   * Reserves an option for a short window, or `null` for a caller that cannot be
   * identified.
   *
   * The caller is first and separate from the context, matching
   * `TravelTripSource.save(userId, input)` — this is the per-user half, so it
   * carries the identity the catalogue half does not have.
   */
  hold(
    userId: string | undefined,
    context: SupplyContext,
    request: SupplyReservationRequest,
  ): Promise<SupplyReservation | null>;

  /**
   * Confirms a booking, or `null` for a caller that cannot be identified.
   *
   * Approval-gated at the tool, never here: a source is not where a human is
   * asked. Stage 4 wires it to a `BookingStore` and the `bookings` table.
   */
  book(
    userId: string | undefined,
    context: SupplyContext,
    request: SupplyReservationRequest,
  ): Promise<SupplyReservation | null>;
}
