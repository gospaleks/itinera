import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { DRIZZLE, type DrizzleDatabase } from './drizzle.provider';

/**
 * Database-level operations that belong to no single aggregate.
 *
 * Repositories own their own queries; this exists so that other modules — the
 * readiness probe today — can reach the connection without importing the
 * Drizzle client themselves, which conventions §2 reserves for the data layer.
 */
@Injectable()
export class DatabaseService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDatabase) {}

  /** Throws if the database is unreachable or refusing queries. */
  async ping(): Promise<void> {
    await this.db.execute(sql`select 1`);
  }
}
