import type { Mastra } from '@mastra/core/mastra';
import {
  Inject,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { McpModule } from '../mcp';
import { BookingsModule } from '../modules/bookings';
import { TripsModule } from '../modules/trips';
import { UsersModule } from '../modules/users';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { ApprovalsService } from './approvals.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { MASTRA_INSTANCE, mastraProvider } from './mastra.provider';
import { SelectionsService } from './selections.service';
import { SuspendedRunsService } from './suspended-runs.service';
import { ThreadsController } from './threads.controller';
import { ThreadsService } from './threads.service';
import { TitlesService } from './titles.service';

@Module({
  // `AgentModule` still owns no table. It imports `UsersModule` and
  // `TripsModule` for the same reason `AuthModule` imports the first — to read
  // and write application data through the service of the module that owns it,
  // here the caller's travel profile and their saved trips
  // (docs/01-architecture.md §3.2). That is not only tidiness for trips:
  // `TripsService.requireOwned` is where a trip is proved to belong to the
  // caller, so going through the service is what makes an agent tool unable to
  // read a row without that check. `McpModule` is the same shape of dependency
  // for tools that arrive over MCP: it exports a loader function, never a
  // client, so nothing in this module knows a transport exists.
  //
  // The import order also decides shutdown order — NestJS runs those hooks
  // children-first, so MCP transports close before this module flushes
  // observability and shuts Mastra down (CLAUDE.md §4.5.56).
  imports: [UsersModule, TripsModule, BookingsModule, McpModule],
  controllers: [AgentController, ChatController, ThreadsController],
  providers: [
    mastraProvider,
    AgentService,
    ApprovalsService,
    ChatService,
    SelectionsService,
    // The discovery both HITL services read through. One storage query, two
    // predicates — see the service for why the predicates cannot be shared.
    SuspendedRunsService,
    ThreadsService,
    TitlesService,
  ],
  exports: [MASTRA_INSTANCE],
})
export class AgentModule
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  constructor(@Inject(MASTRA_INSTANCE) private readonly mastra: Mastra) {}

  /**
   * Creates the `mastra_*` tables before the first request rather than during
   * the first one.
   *
   * Mastra wraps its store in a proxy that runs `init()` lazily, on whatever
   * method happens to be called first. Left alone, that first call is
   * `close()` during shutdown — so a schema bootstrap would run at teardown,
   * after the work it was meant to support. The cost is identical either way,
   * one init per application instance; only the moment differs, and a database
   * that cannot be reached should fail the boot loudly instead of the exit
   * quietly.
   */
  async onApplicationBootstrap(): Promise<void> {
    await this.mastra.getStorage()?.init();
  }

  /**
   * `onApplicationShutdown`, deliberately later than `DatabaseModule`'s
   * `onModuleDestroy`: NestJS closes the HTTP server between the two, so a
   * streaming response in flight keeps its storage until it has finished.
   *
   * **Flush before shutdown, and the order is the whole point.** An earlier
   * version of this hook called `mastra.shutdown()` alone, on the reasoning
   * that it closes the store and the observability exporters itself. It does —
   * but it closes them in the wrong order: `storage.close()` runs *before*
   * `observability.shutdown()` (`@mastra/core/dist/mastra-Qdk2LI3v.js:4379`),
   * so the exporter's final flush writes into a `pg.Pool` that has already
   * ended.
   *
   * What that costs is not obvious from the symptom. The failed batch is
   * re-buffered and a retry timer is armed — and then `shutdown()` clears that
   * timer and the process exits, so every span still buffered is lost. The
   * exporter reports it as a single `warn` and nothing else. The batch window
   * is 5 s, which means the spans most reliably destroyed are the most recent
   * ones: exactly the ones a trace is being read for.
   *
   * `observability.flush()` is public and drains the exporters while the pool
   * is still alive, so `shutdown()` afterwards finds an empty buffer and the
   * two-step teardown is idempotent. Nothing is caught here: a failure to
   * release the pool is what this hook exists to surface.
   */
  async onApplicationShutdown(): Promise<void> {
    await this.mastra.observability.flush();
    await this.mastra.shutdown();
  }
}
