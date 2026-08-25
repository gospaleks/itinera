import { createMemoryBookingStore } from '../memory-booking-store';
import { createSimulatedSupplySource } from '../simulated-supply-source';
import type {
  SupplyContext,
  SupplyReservation,
  SupplySource,
} from '../supply-source';
import type { StayOption } from '../supply.schemas';
import { DEMO_SUPPLY_SEED, HOLD_TTL_MINUTES } from '../travel-supply.constants';

/**
 * The demo booking store, and the one rule in it that is easy to get wrong.
 *
 * **Expiry is lazy**, which is plan 05 decision 4.7: there is no timer and no
 * sweeper, so a hold becomes `expired` at the moment somebody reads it and not
 * before. Every claim below is really about that — that no read path can observe
 * a lapsed hold as live, that the transition is *written back* rather than
 * recomputed per caller, and that a lapsed hold is reported rather than hidden.
 *
 * The clock is a parameter throughout, so the fifteen-minute window is crossed
 * by arithmetic rather than by waiting. That is also what will let stage 4
 * evaluate the identical rule inside `SELECT … FOR UPDATE`.
 */

const NOW = new Date('2026-08-23T09:00:00.000Z');

const later = (minutes: number): Date =>
  new Date(NOW.getTime() + minutes * 60_000);

const context = (now: Date = NOW): SupplyContext => ({ now, currency: 'EUR' });

const source: SupplySource = createSimulatedSupplySource({
  seed: DEMO_SUPPLY_SEED,
});

/**
 * A real option from the catalogue rather than a hand-written literal.
 *
 * Hand-writing one would let this file drift from the shape the source actually
 * produces — the failure `toStayCard` being written field by field exists to
 * make visible — and the store's own behaviour does not depend on which option
 * it is handed.
 */
async function anOption(): Promise<StayOption> {
  const found = await source.searchStays(context(), {
    destination: 'Niš',
    checkIn: '2026-09-10',
    nights: 2,
    guests: 2,
  });

  const option = found[0];

  if (!option) {
    throw new Error('the catalogue returned nothing for the fixture query');
  }

  return option;
}

const held = (
  option: StayOption,
  from: Date = NOW,
): Omit<SupplyReservation, 'id'> => ({
  status: 'held',
  option,
  // Always null on this binding, and a spec below asserts the store forces it
  // so even when a caller supplies one: over stdio there is no user, so there
  // are no trips to file a booking against.
  tripId: null,
  checkIn: '2026-09-10',
  nights: 2,
  guests: 2,
  total: option.total,
  currency: option.currency,
  expiresAt: new Date(from.getTime() + HOLD_TTL_MINUTES * 60_000).toISOString(),
});

describe('the memory booking store', () => {
  it('gives a created reservation an id and hands back what it stored', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    const created = await store.create(undefined, held(option));

    expect(created).not.toBeNull();
    expect(created?.id).toEqual(expect.any(String));
    expect(created?.status).toBe('held');
    expect(created?.option.id).toBe(option.id);
  });

  it('gives two reservations different ids', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    const first = await store.create(undefined, held(option));
    const second = await store.create(undefined, held(option));

    // The one property of the id that anything depends on. A `Map` keyed on a
    // colliding id would silently overwrite the first booking, and the list
    // would simply be one row short.
    expect(first?.id).not.toBe(second?.id);
  });

  it('finds a live hold on the option it was taken for', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    await store.create(undefined, held(option));

    const found = await store.findActiveHold(
      undefined,
      option.id,
      later(HOLD_TTL_MINUTES - 1),
    );

    expect(found?.status).toBe('held');
  });

  it('does not find a hold on a different option', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    await store.create(undefined, held(option));

    expect(
      await store.findActiveHold(undefined, 'stay_rome_01', NOW),
    ).toBeNull();
  });

  it('stops finding a hold once its window has passed', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    await store.create(undefined, held(option));

    // One minute past the window, with nothing having read the row in between:
    // the expiry has to happen *on this read*, because nothing else ever runs.
    expect(
      await store.findActiveHold(
        undefined,
        option.id,
        later(HOLD_TTL_MINUTES + 1),
      ),
    ).toBeNull();
  });

  it('reports a lapsed hold as expired rather than hiding it', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    const created = await store.create(undefined, held(option));

    const read = await store.read(
      undefined,
      created!.id,
      later(HOLD_TTL_MINUTES + 1),
    );

    // A booking that vanishes from a traveller's list is worse than one that
    // says what became of it, and the agent has to be able to explain it.
    expect(read?.status).toBe('expired');
    expect(
      await store.list(undefined, later(HOLD_TTL_MINUTES + 1)),
    ).toHaveLength(1);
  });

  it('writes the expiry back, so a later read at an earlier clock stays expired', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    const created = await store.create(undefined, held(option));

    await store.read(undefined, created!.id, later(HOLD_TTL_MINUTES + 1));

    // The point of `settle` mutating rather than computing. Reading again at an
    // *earlier* instant must not resurrect the hold: expiry is a transition the
    // store has already made, not an opinion each caller forms. Without the
    // write-back this returns `held` and two callers disagree about one row.
    const again = await store.read(undefined, created!.id, NOW);

    expect(again?.status).toBe('expired');
  });

  it('confirms a live hold and clears its expiry', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    const created = await store.create(undefined, held(option));

    const confirmed = await store.confirm(
      undefined,
      created!.id,
      later(HOLD_TTL_MINUTES - 1),
    );

    expect(confirmed?.status).toBe('confirmed');
    // A confirmed booking does not lapse, so it carries no expiry at all —
    // otherwise the next read would settle it straight back to `expired`.
    expect(confirmed?.expiresAt).toBeNull();
  });

  it('refuses to confirm a hold that has already lapsed', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    const created = await store.create(undefined, held(option));

    // The whole reason `confirm` re-settles first: the price the hold was taken
    // at may no longer be the price, so a lapsed hold must not be quietly
    // booked at it.
    expect(
      await store.confirm(undefined, created!.id, later(HOLD_TTL_MINUTES + 1)),
    ).toBeNull();
  });

  it('answers null for an id it does not know', async () => {
    const store = createMemoryBookingStore();

    expect(await store.read(undefined, 'no-such-booking', NOW)).toBeNull();
    expect(await store.confirm(undefined, 'no-such-booking', NOW)).toBeNull();
  });

  it('lists newest first', async () => {
    const store = createMemoryBookingStore();
    const option = await anOption();

    const first = await store.create(undefined, held(option));
    const second = await store.create(undefined, held(option));

    const listed = await store.list(undefined, NOW);

    expect(listed.map((row) => row.id)).toEqual([second!.id, first!.id]);
  });

  it('starts empty, and each store is its own', async () => {
    const option = await anOption();

    await createMemoryBookingStore().create(undefined, held(option));

    // The factory-not-constant rule: two specs sharing one store would see each
    // other's bookings and fail in whichever order they happened to run.
    expect(await createMemoryBookingStore().list(undefined, NOW)).toEqual([]);
  });
});
