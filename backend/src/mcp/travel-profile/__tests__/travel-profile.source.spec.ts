import type { Trip } from '../../../database/schema/trips';
import {
  TripAccessDeniedException,
  TripNotFoundException,
} from '../../../modules/trips/exceptions';
import type { TripsService } from '../../../modules/trips';
import { ItinerarySchema } from '../../../modules/trips/dto/itinerary.schema';
import type { UsersService } from '../../../modules/users';
import {
  emptyPreferences,
  type TravelPreferences,
  type UpdatePreferencesRequest,
} from '../../../modules/users/dto';
import { TRIP_LIST_LIMIT } from '../travel-profile.constants';
import {
  createUserProfileSource,
  createUserTripSource,
} from '../travel-profile.source';
import {
  DEMO_PROFILE,
  DEMO_TRIPS,
  createDemoProfileSource,
  createDemoTripSource,
} from '../travel-profile.demo';

/**
 * The two data sources behind one interface.
 *
 * **What this defends.** The interface is the security boundary of this stage,
 * so both implementations have to keep the same promise about an unidentifiable
 * caller — `null`, never a fallback — and the demo one has to be genuinely
 * isolated, because it is what an Inspector session and every future spec write
 * into.
 *
 * **Faked:** `UsersService`, as a two-method object. It is a real dependency
 * with a database behind it, and the assertions here are about *which* method
 * this adapter calls with *which* argument — questions a real service would
 * answer more slowly and no more convincingly. The spec that proves the adapter
 * reads the right row against real PostgreSQL is `test/agent-profile-tool.e2e-spec.ts`.
 */

/** The two `UsersService` methods this adapter is allowed to reach for. */
function fakeUsers(profile: TravelPreferences = emptyPreferences()): {
  users: UsersService;
  calls: { method: string; userId: string; patch?: UpdatePreferencesRequest }[];
} {
  const calls: {
    method: string;
    userId: string;
    patch?: UpdatePreferencesRequest;
  }[] = [];

  return {
    calls,
    users: {
      findPreferences: (userId: string) => {
        calls.push({ method: 'findPreferences', userId });
        return Promise.resolve(profile);
      },
      updatePreferences: (userId: string, patch: UpdatePreferencesRequest) => {
        calls.push({ method: 'updatePreferences', userId, patch });
        return Promise.resolve({ ...profile, ...patch });
      },
    } as unknown as UsersService,
  };
}

const USER = '0199f2f0-0000-7000-8000-000000000002';

describe('createUserProfileSource', () => {
  it('reads through findPreferences, the non-throwing read', async () => {
    // `getPreferences` throws `UserNotFoundException` for an unknown id, and an
    // exception raised inside the model pipeline cannot reach the error envelope
    // (CLAUDE.md §4.5.33). An account deleted inside its token's window must
    // plan without a profile, not fail the turn.
    const { users, calls } = fakeUsers();

    await createUserProfileSource(users).read(USER);

    expect(calls).toEqual([{ method: 'findPreferences', userId: USER }]);
  });

  it('writes through updatePreferences, which merges under a row lock', async () => {
    const { users, calls } = fakeUsers();

    await createUserProfileSource(users).update(USER, { pace: 'packed' });

    expect(calls).toEqual([
      { method: 'updatePreferences', userId: USER, patch: { pace: 'packed' } },
    ]);
  });

  it('answers null for an unidentified caller, and asks nothing', async () => {
    // The important half. On the agent path the id comes from
    // `MASTRA_RESOURCE_ID_KEY`, so its absence is a wiring fault — and the one
    // thing that must not happen then is handing somebody a document that looks
    // like theirs. Not reaching the service at all is what makes that true.
    const { users, calls } = fakeUsers();

    await expect(
      createUserProfileSource(users).read(undefined),
    ).resolves.toBeNull();
    expect(calls).toEqual([]);
  });

  it('refuses a write for an unidentified caller, and stores nothing', async () => {
    const { users, calls } = fakeUsers();

    await expect(
      createUserProfileSource(users).update(undefined, { pace: 'packed' }),
    ).resolves.toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('createDemoProfileSource', () => {
  it('serves a filled profile, not an empty document', async () => {
    // An empty one would make the Inspector demo prove less than nothing:
    // `renderTravelProfile` returns null for it, and a `resources/read` of
    // all-nulls cannot show that the shape carries meaning.
    await expect(
      createDemoProfileSource().read(undefined),
    ).resolves.toMatchObject({
      homeCity: DEMO_PROFILE.homeCity,
      interests: DEMO_PROFILE.interests,
    });
  });

  it('ignores the caller entirely, because there is none to scope to', async () => {
    const source = createDemoProfileSource();

    await expect(source.read(undefined)).resolves.toEqual(
      await source.read('any-user-id-at-all'),
    );
  });

  it('keeps a write, so an Inspector session can see the profile change', async () => {
    const source = createDemoProfileSource();

    await source.update(undefined, { pace: 'packed' });

    await expect(source.read(undefined)).resolves.toMatchObject({
      pace: 'packed',
    });
  });

  it('validates the merged document rather than the patch', async () => {
    // The same rule the real source obeys (CLAUDE.md §4.5.28). Clearing a scalar
    // with `null` has to leave a document the schema still accepts.
    const source = createDemoProfileSource();

    await source.update(undefined, { homeCity: null });

    await expect(source.read(undefined)).resolves.toMatchObject({
      homeCity: null,
      // Untouched fields survive the merge — it is a spread, not a replace.
      homeAirport: DEMO_PROFILE.homeAirport,
    });
  });

  it('gives each instance its own document', async () => {
    // Two Inspector runs, or two specs, must not see each other's writes. The
    // factory clones `DEMO_PROFILE` rather than sharing it.
    const first = createDemoProfileSource();
    const second = createDemoProfileSource();

    await first.update(undefined, { pace: 'packed' });

    await expect(second.read(undefined)).resolves.toMatchObject({
      pace: DEMO_PROFILE.pace,
    });
  });

  it('does not let a read mutate the stored document', async () => {
    const source = createDemoProfileSource();
    const profile = (await source.read(undefined))!;

    profile.homeCity = 'Somewhere else';

    await expect(source.read(undefined)).resolves.toMatchObject({
      homeCity: DEMO_PROFILE.homeCity,
    });
  });
});

/** The three `TripsService` methods the trip adapter is allowed to reach for. */
function fakeTrips(
  behaviour: {
    get?: () => Promise<{
      trip: Trip;
      itinerary: ReturnType<typeof itinerary>;
    }>;
  } = {},
): {
  trips: TripsService;
  calls: { method: string; userId: string; arg?: unknown }[];
} {
  const calls: { method: string; userId: string; arg?: unknown }[] = [];

  return {
    calls,
    trips: {
      list: (userId: string, limit: number) => {
        calls.push({ method: 'list', userId, arg: limit });
        return Promise.resolve([]);
      },
      get: (userId: string, tripId: string) => {
        calls.push({ method: 'get', userId, arg: tripId });

        return behaviour.get
          ? behaviour.get()
          : Promise.resolve({ trip: tripRow(userId), itinerary: itinerary() });
      },
      create: (userId: string, input: unknown) => {
        calls.push({ method: 'create', userId, arg: input });
        return Promise.resolve(tripRow(userId));
      },
    } as unknown as TripsService,
  };
}

const itinerary = () => ItinerarySchema.parse({ destination: 'Rome' });

const tripRow = (userId: string): Trip => ({
  id: '0198f2c1-4a10-7b3e-9c22-6f1d4a8e0001',
  userId,
  title: 'Rim',
  status: 'draft',
  itinerary: itinerary(),
  createdAt: new Date('2026-04-02T09:15:00.000Z'),
  updatedAt: new Date('2026-04-02T09:15:00.000Z'),
});

describe('createUserTripSource', () => {
  it('lists through the service, bounded by the model’s budget', async () => {
    // `TRIP_LIST_LIMIT`, not `TRIP_LIST_LIMIT_HTTP`. The two exist because they
    // are bounded by different things — a person scrolls a list, a model pays
    // for it — and passing the wrong one here would put a hundred trip
    // summaries into every prompt that asks about past plans.
    const { trips, calls } = fakeTrips();

    await createUserTripSource(trips).list(USER);

    expect(calls).toEqual([
      { method: 'list', userId: USER, arg: TRIP_LIST_LIMIT },
    ]);
  });

  it('reads one trip through the service, which is where ownership is checked', async () => {
    const { trips, calls } = fakeTrips();

    const trip = await createUserTripSource(trips).read(USER, 'trip-id');

    expect(calls).toEqual([{ method: 'get', userId: USER, arg: 'trip-id' }]);
    expect(trip).toMatchObject({ id: tripRow(USER).id, title: 'Rim' });
  });

  it('collapses "no such trip" and "not yours" into one null', async () => {
    // **Deliberate, and different from the HTTP route's answer.** `/trips/{id}`
    // distinguishes 404 from 403 because a person needs a legible error. A
    // resource read has no such vocabulary and is reachable by a *model*, so
    // telling the two apart would turn it into a probe for the existence of
    // another user's trips.
    for (const error of [
      new TripNotFoundException(),
      new TripAccessDeniedException(),
    ]) {
      const { trips } = fakeTrips({ get: () => Promise.reject(error) });

      await expect(
        createUserTripSource(trips).read(USER, 'trip-id'),
      ).resolves.toBeNull();
    }
  });

  it('lets a genuine failure through rather than reporting "no such trip"', async () => {
    // The catch is narrow on purpose. A database fault reported as a missing
    // trip would tell the user their plan is gone; letting it reach the tool's
    // own catch produces "could not be read just now", which is true.
    const { trips } = fakeTrips({
      get: () => Promise.reject(new Error('the database is on fire')),
    });

    await expect(
      createUserTripSource(trips).read(USER, 'trip-id'),
    ).rejects.toThrow('on fire');
  });

  it('saves through the service, which validates before storing', async () => {
    const { trips, calls } = fakeTrips();
    const input = { title: 'Rim', itinerary: itinerary() };

    const saved = await createUserTripSource(trips).save(USER, input);

    expect(calls).toEqual([{ method: 'create', userId: USER, arg: input }]);
    expect(saved).toMatchObject({ title: 'Rim' });
  });

  it('answers null for an unidentified caller, and asks nothing', async () => {
    // The same fail-closed rule the profile source keeps, on all three methods.
    const { trips, calls } = fakeTrips();
    const source = createUserTripSource(trips);

    await expect(source.list(undefined)).resolves.toBeNull();
    await expect(source.read(undefined, 'trip-id')).resolves.toBeNull();
    await expect(
      source.save(undefined, { title: 'Rim', itinerary: itinerary() }),
    ).resolves.toBeNull();

    expect(calls).toEqual([]);
  });
});

describe('createDemoTripSource', () => {
  it('serves trips, not an empty list', async () => {
    // An empty demo set would make the resource template a capability that
    // always fails: `resources/read` matches against what `listResources`
    // enumerated, so with no trips there would be nothing readable behind
    // `traveler://trips/{id}`.
    await expect(createDemoTripSource().list(undefined)).resolves.toHaveLength(
      DEMO_TRIPS.length,
    );
  });

  it('reads one back by the id it advertised', async () => {
    const first = DEMO_TRIPS[0]!;

    await expect(
      createDemoTripSource().read(undefined, first.id),
    ).resolves.toMatchObject({ id: first.id, title: first.title });
  });

  it('answers null for a trip it does not have', async () => {
    await expect(
      createDemoTripSource().read(undefined, 'does-not-exist'),
    ).resolves.toBeNull();
  });

  it('stores a save as a draft, whatever else it was told', async () => {
    // The column defaults to `draft` and nothing in the create path may set a
    // status, so a demo that could produce a state the real write cannot is a
    // demo that misleads.
    const source = createDemoTripSource();

    const saved = await source.save(undefined, {
      title: 'Ohrid',
      itinerary: ItinerarySchema.parse({ destination: 'Ohrid' }),
    });

    expect(saved).toMatchObject({ title: 'Ohrid', status: 'draft' });
    await expect(source.read(undefined, saved!.id)).resolves.toMatchObject({
      title: 'Ohrid',
    });
  });

  it('gives each instance its own list', async () => {
    const first = createDemoTripSource();
    const second = createDemoTripSource();

    await first.save(undefined, {
      title: 'Ohrid',
      itinerary: ItinerarySchema.parse({ destination: 'Ohrid' }),
    });

    await expect(second.list(undefined)).resolves.toHaveLength(
      DEMO_TRIPS.length,
    );
  });
});
