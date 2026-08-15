import { Module } from '@nestjs/common';

import { TripsController } from './trips.controller';
import { TripsRepository } from './trips.repository';
import { TripsService } from './trips.service';

/**
 * Owns `trips`.
 *
 * Only `TripsService` is exported, and it has two consumers rather than one:
 * `TripsController` here, and `AgentModule`, whose `mastra.provider.ts` binds it
 * into the `save_trip` and `list_past_trips` tools through
 * `createUserTripSource`. The agent reaches the table through the service for
 * the same reason `AuthModule` reaches `users` through `UsersService`
 * (docs/01-architecture.md §3.2) — and here it matters more, because the
 * ownership check that makes hard rule 4 hold for trips lives in
 * `TripsService.requireOwned`.
 */
@Module({
  controllers: [TripsController],
  providers: [TripsService, TripsRepository],
  exports: [TripsService],
})
export class TripsModule {}
