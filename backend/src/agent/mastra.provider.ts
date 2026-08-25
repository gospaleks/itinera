import type { MastraModelConfig } from '@mastra/core/llm';
import { Mastra } from '@mastra/core/mastra';
import { type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { loadConfiguration, type AppConfiguration } from '../config';
import {
  MCP_TOOL_LOADER,
  createSimulatedSupplySource,
  createUserBookingStore,
  createUserProfileSource,
  createUserTripSource,
  type McpToolLoader,
  type SupplySource,
  type TravelProfileSource,
  type TravelTripSource,
} from '../mcp';
import { BookingsService } from '../modules/bookings';
import { TripsService } from '../modules/trips';
import { UsersService } from '../modules/users';
import {
  TRAVEL_AGENT_ID,
  buildChatModel,
  createTravelAgent,
} from './agents/travel.agent';
import { createObservability } from './config/observability.config';
import {
  createMastraStorage,
  resolveMastraStorageUrl,
} from './config/storage.config';
import type { TripLinkVerifier } from '../mcp/travel-supply/travel-supply.tools';
import type { TravelProfileLoader } from './context/profile-injection';
import type { ToolHttpDeps } from './tools';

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
  /**
   * The cheap model the scope guardrail classifies with.
   *
   * A third field for the same reason `titleModel` is a second one: it runs on
   * **every** turn, before the chat model, so pointing it at the chat model's
   * mock would put a classification in front of every recorded chat call and
   * feed the classifier a reply scripted to be a travel answer.
   */
  classifierModel?: MastraModelConfig;

  /**
   * The native tools' transport, for a spec that drives a real tool turn.
   *
   * The only non-model field here, and it earns its place for the same reason
   * the others are here: it is a substitution the e2e suite needs and `src/`
   * never makes. Stage 5 left the tools with no seam because nothing was
   * expected to substitute them; automating the progress-event checks
   * (CLAUDE.md §4.5.47) is what changed that.
   */
  toolHttp?: ToolHttpDeps;

  /**
   * Whether untrusted tool output is marked. **On unless explicitly disabled.**
   *
   * The second non-model field, and the only one whose absence is a security
   * property rather than a capability. It is here for `npm run demo:injection`
   * and for nothing else — the stage 6 demonstration has to run each attack
   * with the shield and without it, since a before/after is the only thing that
   * can say the shield made a difference. See `TravelAgentDeps` for why the
   * default is the protected direction.
   */
  shieldToolResults?: boolean;
}

/**
 * What the runtime needs from the rest of the application.
 *
 * Separate from `MastraModelOverrides`, and required rather than optional,
 * because the two mean opposite things: an override is a test's choice to
 * substitute something, while a dependency is something the instance does not
 * work without. Collapsing them into one optional bag is how the e2e suite would
 * end up silently running an agent that personalises nothing.
 */
export interface MastraDependencies {
  /** Reads the caller's travel profile. Never throws for an unknown user. */
  loadPreferences: TravelProfileLoader;
  /**
   * Resolves the MCP tools the agent may use, once per turn.
   *
   * Required for the same reason `loadPreferences` is: forgetting it does not
   * fail loudly, it produces an agent that has silently lost a capability.
   */
  loadMcpTools: McpToolLoader;
  /**
   * Where the agent's `get_traveler_profile` tool reads from.
   *
   * Required for the third time and for the third identical reason: an optional
   * data source is one a call site can forget, and forgetting this one produces
   * an agent whose profile tool answers "no signed-in traveller" for everybody,
   * which looks like a bug in authentication rather than a missing argument.
   */
  profileSource: TravelProfileSource;
  /**
   * Where `list_past_trips` and `save_trip` read and write.
   *
   * Required for the same reason `profileSource` is, and the failure mode is
   * worse: forgetting it produces an agent that offers to save a plan — the
   * system prompt says so — and then reports that nothing could be saved.
   */
  tripSource: TravelTripSource;
  /**
   * Where `search_stays` looks, or absent when the supply feature is off.
   *
   * **The one optional source, and the only one whose absence is a supported
   * deployment** rather than a mistake. The three above are required because
   * forgetting one produces an agent that has silently lost a capability its
   * prompt still claims; this one cannot do that, because the prompt is
   * generated from the tools that resolved and says nothing about stays when
   * there are none. `SUPPLY_PROVIDER=off` is exactly this field being absent.
   */
  supplySource?: SupplySource;
  /**
   * Proves a `tripId` belongs to the caller, enabling the trip link on
   * `create_booking`.
   *
   * Optional for the same reason `supplySource` is, and absent for the same kind
   * of deployment: this is a *capability*, and its presence is what puts
   * `tripId` in the tool's input schema. Nothing here degrades when it is
   * missing — the field simply does not exist, which is the honest state for a
   * binding that cannot check ownership.
   */
  tripLink?: TripLinkVerifier;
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
  deps: MastraDependencies,
  overrides: MastraModelOverrides = {},
): Mastra {
  return new Mastra({
    storage: createMastraStorage(resolveMastraStorageUrl(config)),
    observability: createObservability(),
    agents: {
      // Key matches the agent's own id. They are allowed to differ, which only
      // makes `getAgent(key)` and `getAgentById(id)` ambiguous.
      [TRAVEL_AGENT_ID]: createTravelAgent(
        {
          // A chain rather than a single model when AGENT_MODEL_FALLBACK is
          // set. An override stays exactly what the spec passed: substituting
          // the model is a test's way of saying "this model and no other", and
          // silently appending a configured fallback behind it would put a real
          // provider on the critical path of a suite that must not reach one.
          chat:
            overrides.model ??
            buildChatModel(config.agent.model, config.agent.modelFallback),
          // The lite model, by decision: a title is a one-line summary and does
          // not need the model that plans the trip
          // (docs/plans/02-agent-core.md §4.5).
          title: overrides.titleModel ?? config.agent.modelLite,
          // The lite model again, and here it is a quota decision as much as a
          // cost one: the classifier runs on every turn, so putting it on the
          // main model would double the requests against the tighter of the two
          // free-tier limits (plan §5, §7).
          classifier: overrides.classifierModel ?? config.agent.modelLite,
        },
        {
          loadPreferences: deps.loadPreferences,
          loadMcpTools: deps.loadMcpTools,
          profileSource: deps.profileSource,
          tripSource: deps.tripSource,
          supplySource: deps.supplySource,
          tripLink: deps.tripLink,
          toolHttp: overrides.toolHttp,
          shieldToolResults: overrides.shieldToolResults,
        },
      ),
    },
  });
}

export const mastraProvider: Provider = {
  // ConfigService is injected for ordering only, exactly like
  // databasePoolProvider: it cannot exist until ConfigModule has merged .env
  // into process.env, and loadConfiguration() reads process.env. UsersService is
  // a real dependency — it is how the agent reads a caller's travel profile,
  // through the module that owns the table rather than by querying it
  // (docs/01-architecture.md §3.2). MCP_TOOL_LOADER is the same kind of thing
  // for the tools that arrive over MCP: a function, not the client, so nothing
  // here knows a transport exists.
  inject: [
    ConfigService,
    UsersService,
    TripsService,
    BookingsService,
    MCP_TOOL_LOADER,
  ],
  provide: MASTRA_INSTANCE,
  useFactory: (
    _config: ConfigService,
    users: UsersService,
    trips: TripsService,
    bookings: BookingsService,
    loadMcpTools: McpToolLoader,
  ): Mastra => {
    // Read once and named, rather than called inline as it was until stage 3:
    // the supply binding below needs two fields off it, and calling
    // `loadConfiguration()` twice in one expression reads as though the two
    // could differ. (They cannot — it memoises — which is exactly why the
    // duplication would be misleading rather than wrong.)
    const config = loadConfiguration();

    return createMastra(config, {
      // The non-throwing read: a chat turn for an account deleted inside its
      // token's window plans without a profile rather than failing.
      loadPreferences: (userId) => users.findPreferences(userId),
      loadMcpTools,
      // The same service again, behind the interface the travel-profile MCP
      // server's tools are written against. Two readers of one table rather than
      // two copies of one query: the prompt injection needs the profile every
      // turn, the tool needs it only when the model asks.
      profileSource: createUserProfileSource(users),
      // The trips table, through the module that owns it — and specifically
      // through `TripsService.requireOwned`, which is where a trip is proved to
      // belong to the caller. The agent never reaches the repository, so there
      // is no path by which a tool could read a row without that check.
      tripSource: createUserTripSource(trips),
      // **Bound at last, in plan 05 stage 3**, which is the commit the previous
      // comment here was waiting for. Stages 1 and 2 left this `undefined` on
      // both settings deliberately: `travel.agent.ts` builds the tools with
      // `selection: 'suspend'` the moment a source exists, so a source without
      // `POST /agent/chat/resume` is an agent that pauses a real chat turn with
      // nothing able to answer it. That route now exists.
      //
      // **`off` is absence and not a null object.** `undefined` means the tools
      // are never built, so they never enter the agent's set, never ship their
      // JSON Schema to the provider on every turn, and never make
      // `renderToolGuidance` claim a capability the deployment lacks — the
      // failure mode §4.6.13 exists to prevent. `travel.agent.spec.ts` → *the
      // supply switch* asserts the tool set and prompt are byte-identical to
      // phase 4's when it is off.
      //
      // Built once here rather than per turn: the catalogue is seeded and
      // stateless, holds no per-user data, and derives every value from `seed`
      // — so one instance for the process is correct as well as cheap. This is
      // also `config.supply.seed`'s first production reader; until now only
      // specs read it.
      //
      // **A browser cannot answer one of these until stage 5.** The cards, the
      // resume hook and the reload path are all frontend work, so a suspended
      // turn currently renders as a tool call frozen at `input-available`. Run
      // with `SUPPLY_PROVIDER=off`, or against the `?stream=` fixtures, while
      // working on anything else in the chat.
      //
      // **Stage 4 gave it a booking store**, which is what turns `hold_option`
      // and `create_booking` from tools that always answer "nothing was
      // reserved" into tools that write a row the traveller owns. The store is
      // the *second* seam in this directory and it exists for a different reason
      // from the source: a catalogue is not per-user and may be shared with the
      // stdio process, while a booking is emphatically the traveller's, so it
      // gets the ADR-0003 demo/real split that the catalogue does not need.
      supplySource:
        config.supply.provider === 'simulated'
          ? createSimulatedSupplySource({
              seed: config.supply.seed,
              bookingStore: createUserBookingStore(bookings),
            })
          : undefined,
      // Enables the trip link on `create_booking`, and only here. Its presence
      // is what puts `tripId` in that tool's input schema at all — the MCP
      // binding has no caller, so it has no trips and cannot honour the field.
      // `TripsService.requireOwned` is the proof, reached through the module
      // that owns the table rather than by querying it.
      tripLink: {
        verify: async (userId, tripId) => {
          // Caught here rather than left to the caller's own `catch`:
          // `requireOwned` throws 403/404 for its HTTP callers, and a verifier
          // that answers a boolean contract by throwing would work only for as
          // long as everyone remembers it does.
          try {
            await trips.requireOwned(userId, tripId);

            return true;
          } catch {
            return false;
          }
        },
      },
    });
  },
};
