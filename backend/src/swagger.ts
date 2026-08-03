import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  type OpenAPIObject,
  SwaggerModule,
} from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';

import type { AppConfiguration } from './config';

/** Not affected by the global prefix — this is the full path. */
export const SWAGGER_PATH = 'api/docs';

/** Referenced by `@ApiBearerAuth(ACCESS_TOKEN_SECURITY)` on protected routes. */
export const ACCESS_TOKEN_SECURITY = 'access-token';

/**
 * Referenced by `@ApiCookieAuth(REFRESH_COOKIE_SECURITY)` on the two routes that
 * read the refresh cookie. Named explicitly rather than inheriting
 * `addCookieAuth`'s default, so the scheme name is a declaration here and not a
 * library detail two files away.
 */
export const REFRESH_COOKIE_SECURITY = 'cookie';

/**
 * The one place the OpenAPI document is described.
 *
 * Both the running server and `npm run openapi:export` call this, so the
 * interactive docs and the committed `openapi.json` cannot disagree.
 */
export function buildOpenApiDocument(
  app: INestApplication,
  config: AppConfiguration,
): OpenAPIObject {
  const builder = new DocumentBuilder()
    .setTitle('Itinera API')
    .setDescription(
      'Agentic AI travel planning. Authenticate with a bearer access token; ' +
        'the refresh token is an httpOnly cookie scoped to /api/v1/auth and is ' +
        'never returned in a response body.',
    )
    .setVersion('0.1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      ACCESS_TOKEN_SECURITY,
    )
    .addCookieAuth(
      'refresh_token',
      { type: 'apiKey', in: 'cookie', name: 'refresh_token' },
      REFRESH_COOKIE_SECURITY,
    )
    // Declared explicitly: Postman does not inherit a server URL otherwise.
    .addServer(config.app.apiUrl)
    .build();

  // nestjs-zod generates schemas that need a pass to become valid OpenAPI.
  return cleanupOpenApiDoc(SwaggerModule.createDocument(app, builder));
}
