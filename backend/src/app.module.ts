import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';

import { AgentModule } from './agent';
import { AllExceptionsFilter } from './common';
import { AppConfigModule, THROTTLERS, loadConfiguration } from './config';
import { buildLoggerOptions } from './config/logger.config';
import { DatabaseModule } from './database';
import { AuthModule, JwtAuthGuard } from './modules/auth';
import { HealthModule } from './modules/health/health.module';
import { BookingsModule } from './modules/bookings';
import { TripsModule } from './modules/trips';
import { UsersModule } from './modules/users';

@Module({
  imports: [
    AppConfigModule,

    LoggerModule.forRootAsync({
      // ConfigService is injected to force ordering, not for its value: it
      // cannot exist until ConfigModule has merged .env into process.env, which
      // is what loadConfiguration() reads.
      inject: [ConfigService],
      useFactory: () => buildLoggerOptions(loadConfiguration()),
    }),

    // In-memory storage, one instance per application. No Redis: this is a
    // thesis demo with a single process, and a shared store would be
    // infrastructure with nothing to serve (docs/plans/01, Risks).
    ThrottlerModule.forRoot(THROTTLERS),

    DatabaseModule,
    HealthModule,
    UsersModule,
    AuthModule,
    TripsModule,
    BookingsModule,
    AgentModule,
  ],
  providers: [
    // Global guards run in registration order, and this order is deliberate: an
    // unauthenticated flood is rejected before it costs a signature
    // verification (docs/01-architecture.md §6).
    { provide: APP_GUARD, useClass: ThrottlerGuard },

    // Deny by default. Routes opt out with @Public()
    // (docs/03-backend-conventions.md §5.1).
    { provide: APP_GUARD, useClass: JwtAuthGuard },

    // Validation at the boundary: every body, query and param is parsed by the
    // Zod schema on its DTO before a controller sees it.
    { provide: APP_PIPE, useClass: ZodValidationPipe },

    // What actually makes a response schema a boundary. `createZodDto` validates
    // requests only; without this a handler returning an undeclared field would
    // serialise it verbatim, and "password_hash never reaches a response" would
    // be a habit rather than a mechanism (docs/03-backend-conventions.md §3).
    // Routes without @ZodSerializerDto pass through untouched.
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },

    // Registered through DI rather than app.useGlobalFilters() so the filter
    // can inject the logger.
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
