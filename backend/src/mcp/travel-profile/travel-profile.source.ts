import type { UsersService } from '../../modules/users';
import type {
  TravelPreferences,
  UpdatePreferencesRequest,
} from '../../modules/users/dto';
import type { TravelProfileSource } from './travel-profile.types';

/**
 * The real source: one signed-in user's own row, and nobody else's.
 *
 * Reads application data through the module that owns the table rather than by
 * querying it (docs/01-architecture.md §3.2), and adds no query of its own —
 * `findPreferences` is the non-throwing read the agent already uses, and
 * `updatePreferences` already merges inside a transaction under
 * `SELECT … FOR UPDATE`.
 *
 * **`UsersService` is imported as a type only, which is load-bearing.** The
 * import is erased at compile time, so this file compiles to something that
 * mentions no Nest provider — but the stdio entry point still must not import
 * *this* module, because the closure it would pull in at the call site is the
 * whole users module. That is why the demo source lives in
 * `travel-profile.demo.ts` and this one does not.
 *
 * An absent `userId` answers `null` rather than falling back to anything. On the
 * agent path the id comes from `MASTRA_RESOURCE_ID_KEY`, so its absence means a
 * wiring fault, and the one thing that must not happen then is serving somebody
 * a document that looks like theirs.
 */
export function createUserProfileSource(
  users: UsersService,
): TravelProfileSource {
  return {
    read: async (
      userId: string | undefined,
    ): Promise<TravelPreferences | null> => {
      if (!userId) {
        return null;
      }

      // The non-throwing read, deliberately: an account deleted inside its
      // token's window answers with the empty document rather than raising a
      // 404 from inside the model pipeline, where the error envelope cannot
      // reach it (CLAUDE.md §4.5.33).
      return users.findPreferences(userId);
    },

    update: async (
      userId: string | undefined,
      patch: UpdatePreferencesRequest,
    ): Promise<TravelPreferences | null> => {
      if (!userId) {
        return null;
      }

      return users.updatePreferences(userId, patch);
    },
  };
}
