import type { MastraModelConfig } from '@mastra/core/llm';
import { Mastra } from '@mastra/core/mastra';
import { type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { loadConfiguration, type AppConfiguration } from '../config';
import { TRAVEL_AGENT_ID, createTravelAgent } from './agents/travel.agent';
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
 * Language models substituted by the e2e suite.
 *
 * Two fields rather than one because the agent uses two models and a test
 * usually wants to watch only the first. Title generation streams through
 * whichever model it is given, so pointing both at one mock would file title
 * calls alongside chat calls in the same `doStreamCalls` array, at an index
 * that depends on when an unawaited background task happened to finish.
 */
export interface MastraModelOverrides {
  /** The travel agent's conversational model. */
  model?: MastraModelConfig;
  /** The cheap model that names threads. */
  titleModel?: MastraModelConfig;
}

/**
 * Builds the canonical Mastra instance: PostgreSQL-backed storage, persisted
 * tracing, and the registered agents.
 *
 * Exported as a plain function so a script or a test can construct an instance
 * without NestJS. `AgentModule` owns its lifecycle; the HTTP surface is our own
 * controllers under `/api/v1/agent`, never a mounted framework router
 * (docs/adr/0002-first-party-agent-http-surface.md).
 *
 * `overrides` exists for the e2e suite, which substitutes mock language models
 * while keeping the real PostgreSQL storage — the persistence and ownership
 * assertions are the point, and the models are not. Nothing in `src/` passes it.
 */
export function createMastra(
  config: AppConfiguration,
  overrides: MastraModelOverrides = {},
): Mastra {
  return new Mastra({
    storage: createMastraStorage(resolveMastraStorageUrl(config)),
    observability: createObservability(),
    agents: {
      // Key matches the agent's own id. They are allowed to differ, which only
      // makes `getAgent(key)` and `getAgentById(id)` ambiguous.
      [TRAVEL_AGENT_ID]: createTravelAgent(
        overrides.model ?? config.agent.model,
        // The lite model, by decision: a title is a one-line summary and does
        // not need the model that plans the trip (docs/plans/02-agent-core.md §4.5).
        overrides.titleModel ?? config.agent.modelLite,
      ),
    },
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
