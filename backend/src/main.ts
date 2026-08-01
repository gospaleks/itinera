import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module';
import { applyRoutingConventions } from './app.setup';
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

  app.use(cookieParser());
  app.use(helmet());

  // credentials: true is required for the refresh cookie to be sent at all.
  // The origin list is validated in env.schema.ts, which refuses "*" in
  // production precisely because of this combination.
  app.enableCors({
    origin: config.app.corsOrigins,
    credentials: true,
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
