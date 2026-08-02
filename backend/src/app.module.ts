import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { ZodValidationPipe } from 'nestjs-zod';

import { AllExceptionsFilter } from './common';
import { AppConfigModule, loadConfiguration } from './config';
import { buildLoggerOptions } from './config/logger.config';
import { DatabaseModule } from './database';
import { AuthModule } from './modules/auth';
import { HealthModule } from './modules/health/health.module';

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

    DatabaseModule,
    HealthModule,
    AuthModule,

    // ─────────────────────────────────────────────────────────────────
    // MastraModule (phase 2) MUST be imported LAST and mounted under its
    // own prefix. It registers a catch-all controller that will otherwise
    // swallow every route declared above it. CLAUDE.md hard rule 3.
    // ─────────────────────────────────────────────────────────────────
  ],
  providers: [
    // Validation at the boundary: every body, query and param is parsed by the
    // Zod schema on its DTO before a controller sees it.
    { provide: APP_PIPE, useClass: ZodValidationPipe },

    // Registered through DI rather than app.useGlobalFilters() so the filter
    // can inject the logger.
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
