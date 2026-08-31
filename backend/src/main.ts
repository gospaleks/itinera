import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module';
import { applyRoutingConventions } from './app.setup';
import { forwardedForNormaliser } from './common';
import { loadConfiguration } from './config';
import { SWAGGER_PATH, buildOpenApiDocument } from './swagger';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Hold startup logs until the pino logger is installed, so boot messages
    // are in the same format as everything after them.
    bufferLogs: true,
  });

  app.useLogger(app.get(Logger));

  const config = loadConfiguration();

  applyRoutingConventions(app);

  // Behind a reverse proxy — Azure App Service in the deployed topology — the
  // socket address is the proxy's, so `req.ip` is the same value for every
  // caller. That single value is what `ThrottlerGuard` buckets on and what the
  // audit columns on `refresh_tokens` record, so leaving this unset in
  // production turns a per-client rate limit into one global one and files
  // every session against the load balancer.
  //
  // It is equally wrong to set it where there is no proxy: `X-Forwarded-For` is
  // then whatever the client sent, so a caller could reset its own rate-limit
  // bucket on every request. Hence a hop count from configuration rather than a
  // constant, defaulting to 0 — see `TRUST_PROXY` in `env.schema.ts` and
  // `docs/08-deployment.md` §4.
  //
  // The normaliser is installed alongside it and only alongside it: some Azure
  // front ends append the client's source port to `X-Forwarded-For`, which
  // Express does not strip, and a per-connection `req.ip` disables rate
  // limiting silently. With the header untrusted there is nothing to normalise.
  if (config.app.trustProxy > 0) {
    app.set('trust proxy', config.app.trustProxy);
    app.use(forwardedForNormaliser());
  }

  app.use(cookieParser());
  app.use(helmet());

  // credentials: true is required for the refresh cookie to be sent at all.
  // The origin list is validated in env.schema.ts, which refuses "*" in
  // production precisely because of this combination.
  //
  // exposedHeaders is not decoration. Under CORS a browser script may read only
  // the seven safelisted response headers; everything else is invisible to it
  // unless named here — silently, with no error on either side. Without this
  // list a cross-origin client cannot read `X-Thread-Id`, so it cannot learn the
  // id of a conversation it just started (docs/04-api-contract.md §6.1), cannot
  // honour `Retry-After` on a 429, and cannot quote `X-Request-Id` in a bug
  // report. Development runs same-origin behind the Vite proxy and so never
  // exercises this path, which is exactly why it is easy to get wrong and only
  // discovered after a split-origin deployment.
  //
  // Note no test covers it: createTestApp builds its own application and never
  // runs this file, and rate-limit.e2e-spec.ts drives supertest in-process,
  // where CORS does not apply.
  app.enableCors({
    origin: config.app.corsOrigins,
    credentials: true,
    exposedHeaders: [
      'X-Thread-Id',
      'Retry-After',
      'X-Request-Id',
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
      'X-RateLimit-Reset',
    ],
  });

  // Lets NestJS run onModuleDestroy hooks on SIGTERM — the database pool in
  // stage 2 depends on this to close cleanly.
  app.enableShutdownHooks();

  SwaggerModule.setup(SWAGGER_PATH, app, buildOpenApiDocument(app, config), {
    swaggerOptions: { persistAuthorization: true },
  });

  await app.listen(config.app.port);
}

void bootstrap();
