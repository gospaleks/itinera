import { Mastra } from '@mastra/core/mastra';
import { type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { loadConfiguration, type AppConfiguration } from '../config';
import { createObservability } from './config/observability.config';
import { createMastraStorage } from './config/storage.config';

/**
 * Injection token for the application's single Mastra instance.
 *
 * Named MASTRA_INSTANCE, not MASTRA: `@mastra/nestjs` exports its own `MASTRA`
 * token once `MastraModule` is registered (stage 1), and two identically named
 * tokens for the same object would be a debugging trap.
 */
export const MASTRA_INSTANCE = Symbol('MASTRA_INSTANCE');

/**
 * Builds the canonical Mastra instance: PostgreSQL-backed storage and
 * persisted tracing. Agents register here as later stages add them (the
 * travel agent arrives in stage 2).
 *
 * Exported as a plain function so the table-bootstrap check and tests can
 * construct an instance without NestJS. The HTTP mount (`MastraModule`,
 * `/api/agent`, identity injection) is stage 1 and does not exist yet.
 */
export function createMastra(config: AppConfiguration): Mastra {
  return new Mastra({
    storage: createMastraStorage(config),
    observability: createObservability(),
  });
}

export const mastraProvider: Provider = {
  provide: MASTRA_INSTANCE,
  // Injected for ordering only, exactly like databasePoolProvider:
  // ConfigService cannot exist until ConfigModule has merged .env into
  // process.env, and loadConfiguration() reads process.env.
  inject: [ConfigService],
  useFactory: (): Mastra => createMastra(loadConfiguration()),
};
