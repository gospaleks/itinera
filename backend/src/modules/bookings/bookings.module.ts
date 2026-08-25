import { Module } from '@nestjs/common';

import { TripsModule } from '../trips';
import { BookingsController } from './bookings.controller';
import { BookingsRepository } from './bookings.repository';
import { BookingsService } from './bookings.service';

/**
 * Owns `bookings`.
 *
 * Only `BookingsService` is exported, and it has two consumers rather than one:
 * `BookingsController` here, and `AgentModule`, whose `mastra.provider.ts` binds
 * it into the supply tools through `createUserBookingStore`. The agent reaches
 * the table through the service for the reason `docs/01-architecture.md` §3.2
 * gives — and here it matters as much as it does for trips, because the
 * ownership check that makes hard rule 4 hold for bookings lives in
 * `BookingsService.requireOwned`.
 *
 * **It imports `TripsModule`**, which is the second module boundary this one
 * crosses and the only one worth explaining. A booking may be filed against a
 * trip, and a `tripId` that came from a model must be proved to belong to the
 * caller before it is written. That proof is `TripsService.requireOwned` — so
 * this module asks the module that owns `trips` rather than querying the table
 * itself, exactly as `AuthModule` reaches `users` through `UsersService`.
 */
@Module({
  imports: [TripsModule],
  controllers: [BookingsController],
  providers: [BookingsService, BookingsRepository],
  exports: [BookingsService],
})
export class BookingsModule {}
