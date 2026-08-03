import { Inject, Injectable } from '@nestjs/common';

import {
  DRIZZLE,
  schema,
  type DrizzleDatabase,
  type DrizzleExecutor,
} from '../../database';

const { travelProfiles } = schema;

/**
 * Owns the `travel_profiles` table.
 *
 * It lives in `UsersModule` rather than in a module of its own because the only
 * write in phase 1 is the empty row created in the registration transaction, and
 * a transaction spanning two modules would mean handing a `DrizzleTransaction`
 * across a module boundary — the coupling the ownership rule exists to prevent
 * (docs/01-architecture.md §3.2). Phase 3 gives the profile real content and its
 * own module; moving one file then is cheap.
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
}
