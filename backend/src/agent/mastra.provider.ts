import { Mastra } from '@mastra/core/mastra';
import { type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { loadConfiguration, type AppConfiguration } from '../config';
import { createObservability } from './config/observability.config';
import {
  createMastraStorage,
  resolveMastraStorageUrl,
} from './config/storage.config';

/**
 * Injection token for the application's single Mastra instance.
 *
 * Named for the instance rather than the library, so it does not read as an
 * alias of the `Mastra` class imported alongside it in the same files.
 */
export const MASTRA_INSTANCE = Symbol('MASTRA_INSTANCE');

/**
 * Builds the canonical Mastra instance: PostgreSQL-backed storage and
 * persisted tracing. Agents register here as later stages add them (the
 * travel agent arrives in stage 2).
 *
 * Exported as a plain function so a script or a test can construct an instance
 * without NestJS. `AgentModule` owns its lifecycle; the HTTP surface is our own
 * controllers under `/api/v1/agent`, never a mounted framework router
 * (docs/adr/0002-first-party-agent-http-surface.md).
 */
export function createMastra(config: AppConfiguration): Mastra {
  return new Mastra({
    storage: createMastraStorage(resolveMastraStorageUrl(config)),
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
