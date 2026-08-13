import {
  TravelPreferencesSchema,
  type TravelPreferences,
  type UpdatePreferencesRequest,
} from '../../modules/users/dto';
import type { TravelProfileSource } from './travel-profile.types';

/**
 * The profile the server serves when nobody is signed in — which, over stdio, is
 * always.
 *
 * **In its own file, and that is not tidiness.** The stdio entry point imports
 * this module and nothing else that touches data. Keeping
 * `createUserProfileSource` out of it means the stdio process has no import path
 * to `UsersService`, to Drizzle or to `pg` — so it could not read a real user's
 * row even if a bug asked it to. `__tests__/stdio-entrypoint.spec.ts` asserts
 * that closure statically, the same way `process-env-boundary.spec.ts` asserts
 * its own.
 */

/**
 * A plausible traveller, not an empty document.
 *
 * An empty profile would make the Inspector demo prove less than nothing:
 * `renderTravelProfile` returns `null` for one (CLAUDE.md §4.5.35), and a
 * `resources/read` answering all-nulls cannot show that the shape carries
 * meaning. Filled in enough that every field family — scalars, enums, lists —
 * has at least one example a reader can recognise.
 */
export const DEMO_PROFILE: TravelPreferences = TravelPreferencesSchema.parse({
  homeCity: 'Niš',
  homeAirport: 'INI',
  budgetTier: 'mid',
  currency: 'RSD',
  interests: ['food', 'history', 'nature'],
  pace: 'relaxed',
  mornings: 'late',
  dietary: ['vegetarian'],
  accommodationType: 'apartment',
  mobility: 'moderate',
  avoid: ['crowded markets'],
});

/**
 * A source backed by one in-memory document, ignoring the caller entirely.
 *
 * `userId` is accepted and discarded rather than removed from the signature,
 * because the interface is what makes the two sources substitutable — and
 * because discarding it here is the honest statement of what stdio can offer.
 * There is no caller to scope to.
 *
 * Writes are kept, so an Inspector session can call `update_preferences` and see
 * `traveler://profile` change, which is the whole point of exposing a write tool
 * on a demo document. They live for the lifetime of the subprocess and are lost
 * with it; each spec and each Inspector run therefore gets a clean copy, because
 * the factory clones rather than sharing `DEMO_PROFILE`.
 */
export function createDemoProfileSource(): TravelProfileSource {
  let document: TravelPreferences = { ...DEMO_PROFILE };

  return {
    read: (): Promise<TravelPreferences> => Promise.resolve({ ...document }),

    update: (
      _userId: string | undefined,
      patch: UpdatePreferencesRequest,
    ): Promise<TravelPreferences> => {
      // The same merge the real source performs, and for the same reason it is a
      // plain spread: the stored shape is dense, so a key present in the patch
      // wins and `null` clears a scalar without needing a rule
      // (CLAUDE.md §4.5.28). Validating the *merged* document, not the patch, is
      // what keeps a demo write from producing a shape the schema would reject.
      document = TravelPreferencesSchema.parse({ ...document, ...patch });

      return Promise.resolve({ ...document });
    },
  };
}
