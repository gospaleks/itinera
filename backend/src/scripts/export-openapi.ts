import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module';
import { applyRoutingConventions } from '../app.setup';
import { loadConfiguration } from '../config';
import { buildOpenApiDocument } from '../swagger';

/**
 * Writes `backend/openapi.json` without starting a server.
 *
 * The committed document is what Postman imports and what the frontend
 * generates its typed client from, so regenerating it is part of the definition
 * of done for any endpoint change (docs/03-backend-conventions.md §8).
 */
async function exportOpenApi(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: false });

  applyRoutingConventions(app);
  await app.init();

  const document = buildOpenApiDocument(app, loadConfiguration());
  const outputPath = resolve(process.cwd(), 'openapi.json');

  writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  await app.close();

  process.stdout.write(`OpenAPI document written to ${outputPath}\n`);
}

void exportOpenApi();
