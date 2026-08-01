import { type INestApplication, VersioningType } from '@nestjs/common';

export const GLOBAL_PREFIX = 'api';
export const DEFAULT_API_VERSION = '1';

/**
 * Routing conventions that decide every public URL: `/api/v1/...`.
 *
 * Shared by `main.ts` and the OpenAPI export script on purpose. If the script
 * configured routing on its own, the committed `openapi.json` could describe
 * paths the running server does not serve, and the contract the frontend
 * generates its client from would be quietly wrong.
 */
export function applyRoutingConventions(app: INestApplication): void {
  app.setGlobalPrefix(GLOBAL_PREFIX);
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: DEFAULT_API_VERSION,
  });
}
