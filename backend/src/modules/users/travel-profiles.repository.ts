import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import {
  DRIZZLE,
  schema,
  type DrizzleDatabase,
  type DrizzleExecutor,
  type DrizzleTransaction,
} from '../../database';

const { travelProfiles } = schema;

/**
 * Owns the `travel_profiles` table.
 *
 * It lives in `UsersModule` rather than in a module of its own because
 * registration writes the account and the empty profile in one transaction, and a
 * transaction spanning two modules would mean handing a `DrizzleTransaction`
 * across a module boundary — the coupling the ownership rule exists to prevent
 * (docs/01-architecture.md §3.2).
 *
 * The row is one `jsonb` document, read and written whole. Its shape is not this
 * repository's business: `TravelPreferencesSchema` governs it at the service
 * boundary, and what this file guarantees is only that the column holds an object
 * (docs/plans/02-agent-core.md §4.2).
 */
@Injectable()
export class TravelProfilesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDatabase) {}

  /** Creates the empty profile. `preferences` and the timestamps default. */
  async create(
    userId: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<void> {
    await executor.insert(travelProfiles).values({ userId });
  }

  /** The stored document, unparsed, or `null` when there is no profile. */
  async findPreferences(
    userId: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<Record<string, unknown> | null> {
    const [row] = await executor
      .select({ preferences: travelProfiles.preferences })
      .from(travelProfiles)
      .where(eq(travelProfiles.userId, userId))
      .limit(1);

    return row?.preferences ?? null;
  }

  /**
   * The same read, holding the row until the transaction ends.
   *
   * Storing preferences is a read-modify-write of one document, so two patches
   * landing together would otherwise resolve as "last write wins" and silently
   * drop the earlier one. Taking the lock on the read is what makes the merge in
   * `UsersService.updatePreferences` atomic. It takes a `DrizzleTransaction`
   * rather than the wider executor because `FOR UPDATE` outside a transaction
   * locks nothing that outlives the statement.
   */
  async findPreferencesForUpdate(
    userId: string,
    tx: DrizzleTransaction,
  ): Promise<Record<string, unknown> | null> {
    const [row] = await tx
      .select({ preferences: travelProfiles.preferences })
      .from(travelProfiles)
      .where(eq(travelProfiles.userId, userId))
      .limit(1)
      .for('update');

    return row?.preferences ?? null;
  }

  /** Replaces the document. Returns `null` when the user has no profile. */
  async updatePreferences(
    userId: string,
    preferences: Record<string, unknown>,
    executor: DrizzleExecutor = this.db,
  ): Promise<Record<string, unknown> | null> {
    const [row] = await executor
      .update(travelProfiles)
      .set({ preferences })
      .where(eq(travelProfiles.userId, userId))
      .returning({ preferences: travelProfiles.preferences });

    return row?.preferences ?? null;
  }
}
