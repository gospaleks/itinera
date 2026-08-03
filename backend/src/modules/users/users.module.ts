import { Module } from '@nestjs/common';

import { TravelProfilesRepository } from './travel-profiles.repository';
import { UsersController } from './users.controller';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';

/**
 * Owns `users` and `travel_profiles`.
 *
 * Only `UsersService` is exported: `AuthModule` needs to create accounts and
 * read credentials, and it does so through the service rather than by touching
 * either table (docs/01-architecture.md §3.2).
 */
@Module({
  controllers: [UsersController],
  providers: [UsersService, UsersRepository, TravelProfilesRepository],
  exports: [UsersService],
})
export class UsersModule {}
