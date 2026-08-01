import { Global, Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import type { Pool } from 'pg';

import { DatabaseService } from './database.service';
import {
  DATABASE_POOL,
  DRIZZLE,
  databasePoolProvider,
  drizzleProvider,
} from './drizzle.provider';

@Global()
@Module({
  providers: [databasePoolProvider, drizzleProvider, DatabaseService],
  exports: [DRIZZLE, DatabaseService],
})
export class DatabaseModule implements OnModuleDestroy {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /**
   * Closes the connection pool on shutdown. This only runs because `main.ts`
   * calls `enableShutdownHooks()`; without both halves the process would hang
   * on SIGTERM with connections still open.
   */
  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
