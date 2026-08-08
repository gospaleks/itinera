import type { Mastra } from '@mastra/core/mastra';
import {
  Inject,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { MASTRA_INSTANCE, mastraProvider } from './mastra.provider';
import { ThreadsController } from './threads.controller';
import { ThreadsService } from './threads.service';

@Module({
  controllers: [AgentController, ChatController, ThreadsController],
  providers: [mastraProvider, AgentService, ChatService, ThreadsService],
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
   * One call, not two. `Mastra.shutdown()` closes the store and the
   * observability exporters itself (verified in `@mastra/core`), and closing
   * the store first would be worse than redundant — the init proxy would then
   * try to initialise against an ended pool. Nothing is caught here either: a
   * failure to release the pool is exactly what this hook exists to surface.
   */
  async onApplicationShutdown(): Promise<void> {
    await this.mastra.shutdown();
  }
}
