import { Module } from '@nestjs/common';
import {
  ConfigModule as NestConfigModule,
  ConfigService,
} from '@nestjs/config';

import { loadConfiguration, type AppConfiguration } from './configuration';

/**
 * `ConfigService` typed against our own shape, with `infer` enabled so
 * `get('mail.host')` returns `string` rather than `unknown`.
 *
 * Inject it as: `constructor(private readonly config: AppConfigService) {}`
 */
export type AppConfigService = ConfigService<AppConfiguration, true>;

@Module({
  imports: [
    NestConfigModule.forRoot({
      isGlobal: true,
      cache: true,

      // Validation happens inside `loadConfiguration`, deliberately NOT through
      // the `validate` option.
      //
      // With `validate`, @nestjs/config writes the *transformed* result back
      // into process.env, and `assignVariablesToProcess` copies only string,
      // number and boolean values. Our schema turns CORS_ORIGINS into an array,
      // so that variable would silently never make it back — and the next read
      // of process.env would fail with "expected string, received undefined".
      //
      // Without `validate`, the raw .env strings are assigned to process.env
      // first, and `loadConfiguration` parses them once. It still throws at
      // startup on a bad value, which is the property that matters.
      load: [loadConfiguration],
    }),
  ],
})
export class AppConfigModule {}

export { ConfigService };
