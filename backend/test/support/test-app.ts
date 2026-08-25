import type { MastraModelConfig } from '@mastra/core/llm';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  getOptionsToken,
  type ThrottlerModuleOptions,
} from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import { inArray, sql } from 'drizzle-orm';
import type { Response } from 'supertest';
import type { App } from 'supertest/types';

import {
  MASTRA_INSTANCE,
  createMastra,
  type ToolHttpDeps,
} from '../../src/agent';
import { AppModule } from '../../src/app.module';
import { applyRoutingConventions } from '../../src/app.setup';
import { THROTTLERS, loadConfiguration } from '../../src/config';
import { DRIZZLE, schema, type DrizzleDatabase } from '../../src/database';
import {
  MCP_TOOL_LOADER,
  createUserProfileSource,
  createUserTripSource,
  emptyMcpToolLoader,
  type McpToolLoader,
  type SupplySource,
  type TravelProfileSource,
  type TravelTripSource,
} from '../../src/mcp';
import { BookingsService } from '../../src/modules/bookings';
import { TripsService } from '../../src/modules/trips';
import { UsersService } from '../../src/modules/users';
import { createMockModel } from './mock-model';

const { users } = schema;

export interface TestAppOptions {
  /**
   * Leave this off unless the spec is *about* rate limiting.
   *
   * The documented limits are per IP address, and every supertest request comes
   * from the same one, so a flow spec needing six accounts would 429 itself on
   * `register`'s 5-per-hour. Adding a seventh test would then break an unrelated
   * one, which is a bad property for a suite to have.
   */
  throttling?: boolean;

  /**
   * Replaces the travel agent's language model.
   *
   * Storage stays the real PostgreSQL — the assertions worth making are about
   * what lands in `mastra_threads` and `mastra_messages` and about who may read
   * it, none of which a stubbed store would prove. Only the model is faked, and
   * only because the alternative is a networked, rate-limited, non-deterministic
   * dependency in a suite that runs on every change.
   */
  agentModel?: MastraModelConfig;

  /**
   * Replaces the model that names threads. Pass one only to assert on a title.
   *
   * Leaving it unset does **not** fall back to `agentModel`: it gets a mock of
   * its own, below. Title generation is unawaited, so sharing one model would
   * append a title call to `agentModel.doStreamCalls` at an index nothing can
   * predict — and a spec asserting on `doStreamCalls[n]` would start failing
   * intermittently, for a reason that looks nothing like the cause.
   */
  titleModel?: MastraModelConfig;

  /**
   * Replaces the model the scope guardrail classifies with.
   *
   * Unlike the other two, this one has a **default that every agent spec
   * depends on**: leaving it unset still substitutes a mock answering
   * `in_scope en`, because the classifier runs ahead of the chat model on every
   * turn and the alternative is a real network call per turn of the whole
   * suite. Pass one only when the spec is *about* the guardrail — a mock
   * scripted with `out_of_scope sr` makes the agent refuse.
   */
  classifierModel?: MastraModelConfig;

  /**
   * Replaces the native tools' `fetch` (and clock).
   *
   * Only for a spec that drives a real tool turn end to end. Open-Meteo and
   * Frankfurter are keyless but they are also third-party, rate-limited and
   * different every day, so no spec may reach them; `src/agent/__tests__/
   * stub-fetch.ts` builds the stub.
   */
  toolHttp?: ToolHttpDeps;

  /**
   * Replaces the MCP tool loader.
   *
   * **The override is applied whether or not this is set**, and that is the
   * whole point — unlike every other option here, leaving it unset does not
   * mean "use the real thing". The real thing spawns
   * `npx -y @mapbox/mcp-server` as a subprocess and talks MCP to it, so an
   * un-overridden loader would put a registry download and a live Mapbox
   * connection in front of the first chat turn of every spec file. Worse, it
   * would not even be *skippable* by leaving the token unset: `.env` carries
   * `MAPBOX_ACCESS_TOKEN` and `npm test` loads the same file.
   *
   * So the default is a loader that contributes nothing, which is also the
   * production degraded mode and therefore a state worth having most of the
   * suite exercise. Pass one only for a spec that is *about* MCP tools; it
   * should return plain `createTool` fakes, and they still run through the real
   * wrapper — the budget, the deadline and the never-throw envelope are all on
   * the path.
   */
  mcpTools?: McpToolLoader;

  /**
   * Replaces where `get_traveler_profile` reads from.
   *
   * The opposite default to `mcpTools`: leaving it unset uses the **real**
   * source, built from the container's `UsersService`. That is deliberate —
   * unlike Mapbox, this source is the application's own database, which every
   * e2e already talks to, and the assertions worth making about the tool are
   * precisely that it reads the signed-in caller's row and nobody else's.
   *
   * Pass a fake only for a spec about the tool's behaviour when the source
   * misbehaves; the demo source (`createDemoProfileSource`) is the stdio entry
   * point's, not the suite's.
   */
  profileSource?: TravelProfileSource;

  /**
   * Replaces where `list_past_trips` and `save_trip` read and write.
   *
   * Same default as `profileSource`, for the same reason: unset means the
   * **real** source over the container's `TripsService` and the real `trips`
   * table, because the assertions worth making are that a saved plan lands in a
   * row owned by the signed-in caller and that another user's trips are
   * invisible. A fake would prove neither.
   */
  tripSource?: TravelTripSource;

  /**
   * Where `search_stays` looks — and **the switch that decides whether it
   * exists at all**.
   *
   * The opposite default to `profileSource` and `tripSource`: leaving it unset
   * means *no supply tools*, which is `SUPPLY_PROVIDER=off` and is the state
   * every spec written before plan 05 runs in. That is what makes the byte
   * identity claim testable — an untouched spec sees the phase-4 agent exactly.
   *
   * Pass one for a spec that is *about* supply. A plain object satisfying
   * `SupplySource` is usually right — a suspend/resume assertion wants options
   * it chose rather than options a seed produced.
   *
   * **Pass a factory when the spec needs a source with the real booking
   * store.** `createUserBookingStore` needs `BookingsService`, and only the
   * container has one, so the value form cannot reach it — a source built that
   * way has no store, and `hold_option` and `create_booking` then answer
   * "nothing was reserved" for every input. That is correct for a spec about
   * searching and silently wrong for one about booking, which is exactly the
   * kind of substitution §4.5.32 exists to make a compile-time question instead
   * of a debugging session.
   */
  supplySource?:
    SupplySource | ((deps: { bookings: BookingsService }) => SupplySource);
}

export interface TestApp {
  app: INestApplication<App>;
  db: DrizzleDatabase;
  /** Registers a user id for deletion in `close()`. Cascades to profile and tokens. */
  track(userId: string): void;
  close(): Promise<void>;
}

/**
 * An application configured the way `main.ts` configures the real one, for
 * everything a spec can observe.
 *
 * Helmet and CORS are deliberately omitted: they are bootstrap concerns no
 * assertion here touches. `cookieParser` is **not** optional — without it
 * `req.cookies` is undefined and every refresh-cookie route silently behaves as
 * though no cookie arrived.
 */
export async function createTestApp(
  options: TestAppOptions = {},
): Promise<TestApp> {
  const builder = Test.createTestingModule({ imports: [AppModule] });

  if (!options.throttling) {
    // `skipIf` on the module options is the one lever route-level `@Throttle`
    // metadata cannot override, and overriding it here keeps the switch entirely
    // in `test/` — the production guard has no test-only branch in it.
    builder.overrideProvider(getOptionsToken()).useValue({
      throttlers: THROTTLERS,
      skipIf: () => true,
    } satisfies ThrottlerModuleOptions);
  }

  // Unconditional, unlike the block below. See `mcpTools` on the options: the
  // un-overridden loader spawns a subprocess and talks to Mapbox, and no
  // configuration switch turns that off in the test environment, because the
  // test environment loads the same `.env` as development.
  const loadMcpTools = options.mcpTools ?? emptyMcpToolLoader;
  builder.overrideProvider(MCP_TOOL_LOADER).useValue(loadMcpTools);

  if (
    options.agentModel ||
    options.titleModel ||
    options.classifierModel ||
    options.toolHttp ||
    options.mcpTools ||
    options.profileSource ||
    options.tripSource ||
    options.supplySource
  ) {
    // `useFactory`, not `useValue`: the instance needs `UsersService` to read the
    // caller's travel profile, and only the container can supply it. A `useValue`
    // built outside the container could not, and the agent would answer every
    // spec with an unpersonalised prompt — a substitution no assertion about
    // threads or streaming would notice.
    builder.overrideProvider(MASTRA_INSTANCE).useFactory({
      inject: [UsersService, TripsService, BookingsService],
      factory: (
        users: UsersService,
        trips: TripsService,
        bookings: BookingsService,
      ) =>
        createMastra(
          loadConfiguration(),
          {
            loadPreferences: (userId) => users.findPreferences(userId),
            // The same loader the provider override above installs, so the
            // agent and the container cannot disagree about which tools exist.
            loadMcpTools,
            // The real sources by default — see the two options above.
            profileSource:
              options.profileSource ?? createUserProfileSource(users),
            tripSource: options.tripSource ?? createUserTripSource(trips),
            // No `??` fallback, deliberately: unset means *absent*, which is
            // the supply feature switched off. See the option's own note.
            //
            // A **factory** form exists for one reason and it is the same one
            // this whole `useFactory` exists for: a source that wants the real
            // booking store needs `BookingsService`, and only the container has
            // it. A spec passing a plain object gets a source with no store,
            // where `hold_option` and `create_booking` answer "nothing was
            // reserved" — which is right for a spec that is not about booking
            // and silently wrong for one that is.
            supplySource:
              typeof options.supplySource === 'function'
                ? options.supplySource({ bookings })
                : options.supplySource,
            // Always the real one, matching production: its presence is what
            // puts `tripId` in `create_booking`'s schema at all, so a spec that
            // did not get it would be driving a different tool from the one the
            // application ships.
            tripLink: {
              verify: async (userId, tripId) => {
                try {
                  await trips.requireOwned(userId, tripId);

                  return true;
                } catch {
                  return false;
                }
              },
            },
          },
          {
            model: options.agentModel,
            // A throwaway mock rather than `options.agentModel`, so title traffic
            // never lands in the chat model's recorded calls. See `titleModel` above.
            titleModel: options.titleModel ?? createMockModel(['Razgovor']),
            // The default matters more than the other two. The scope classifier
            // runs before the chat model on **every** turn, so leaving it unset
            // would not merely skip a substitution — it would fall through to
            // `config.agent.modelLite` and put a real, quota-metered Gemini call
            // in front of every chat turn in the suite. `in_scope en` is the
            // verdict that lets the turn through unchanged.
            classifierModel:
              options.classifierModel ?? createMockModel(['in_scope en']),
            toolHttp: options.toolHttp,
          },
        ),
    });
  }

  const moduleFixture = await builder.compile();

  const app = moduleFixture.createNestApplication<INestApplication<App>>();
  applyRoutingConventions(app);
  app.use(cookieParser());
  await app.init();

  const db = app.get<DrizzleDatabase>(DRIZZLE);
  const created: string[] = [];

  return {
    app,
    db,

    track(userId: string) {
      created.push(userId);
    },

    async close() {
      // Registration dispatches the verification email without awaiting it;
      // give those in flight a moment to finish before the pool goes away.
      await new Promise((resolve) => setTimeout(resolve, 100));

      if (created.length > 0) {
        // Targeted deletes, never TRUNCATE (docs/03-backend-conventions.md §10).
        //
        // The threads go first, and by raw SQL: `mastra_threads.resourceId`
        // holds a user id but carries no foreign key to `users`, so deleting
        // the user leaves the conversations behind. The Drizzle schema may
        // never declare a `mastra_*` table (src/database/__tests__/
        // mastra-boundary.spec.ts), and that boundary scans `src/database/` —
        // reaching the table from `test/` with an explicit statement is the
        // intended way, not a loophole.
        await db.execute(
          sql`delete from mastra_threads where "resourceId" in (${sql.join(
            created.map((id) => sql`${id}`),
            sql`, `,
          )})`,
        );

        await db.delete(users).where(inArray(users.id, created));
      }

      await app.close();
    },
  };
}

let sequence = 0;

/** Unique and lower-case — `users_email_lowercase` is a CHECK constraint. */
export function uniqueEmail(prefix = 'e2e'): string {
  sequence += 1;
  return `${prefix}-${process.pid}-${sequence}-${Date.now()}@example.test`;
}

/**
 * Pulls one `Set-Cookie` value out of a response, cookie attributes included.
 *
 * Supertest types `headers` as `any`, so the value is narrowed here rather than
 * asserted — a shape change should produce `undefined` and a readable failed
 * expectation, not an unsafe cast that fails somewhere else.
 */
export function extractCookie(
  response: Response,
  name: string,
): string | undefined {
  const header: unknown = response.headers['set-cookie'];
  const cookies = Array.isArray(header) ? header : [header];

  return cookies.find(
    (cookie): cookie is string =>
      typeof cookie === 'string' && cookie.startsWith(`${name}=`),
  );
}

/** The bare value of a cookie, for sending it back on a later request. */
export function cookieValue(setCookie: string): string {
  return setCookie.split(';')[0] ?? '';
}
