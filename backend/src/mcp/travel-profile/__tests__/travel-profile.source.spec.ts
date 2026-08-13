import type { UsersService } from '../../../modules/users';
import {
  emptyPreferences,
  type TravelPreferences,
  type UpdatePreferencesRequest,
} from '../../../modules/users/dto';
import { createUserProfileSource } from '../travel-profile.source';
import { DEMO_PROFILE, createDemoProfileSource } from '../travel-profile.demo';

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
