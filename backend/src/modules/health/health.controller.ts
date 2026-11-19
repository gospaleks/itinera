import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  type HealthCheckResult,
  HealthCheckService,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';

import { Public } from '../../common';
import { loadConfiguration } from '../../config';
import { DatabaseHealthIndicator } from './indicators/database.health-indicator';
import { MailHealthIndicator } from './indicators/mail.health-indicator';

/** What `GET /health/live` answers: Terminus' result plus the running release. */
export type LivenessResult = HealthCheckResult & { version: string };

@ApiTags('health')
// An orchestrator polls these on a fixed schedule and reads a 429 as a failing
// dependency. A rate-limited probe would report the application unhealthy for
// being watched, which is the opposite of what a probe is for.
@SkipThrottle()
@Controller('health')
export class HealthController {
  private readonly version = loadConfiguration().app.version;

  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
    private readonly mail: MailHealthIndicator,
  ) {}

  // `noCache: true` is restated, not decorative. Terminus defaults the options
  // object as a whole (`= { noCache: true, swaggerDocumentation: true }`), so
  // passing `{ swaggerDocumentation: false }` alone leaves `noCache` undefined
  // and silently drops the `Cache-Control: no-cache` header — and a cached
  // liveness answer is exactly what would let the deploy workflow read an old
  // version after a new one went live. Terminus' own Swagger is switched off
  // because its schema has no `version` and declares a 503 this route cannot
  // produce: with no indicators, `check([])` always resolves to `ok`.
  @Get('live')
  @Public()
  @HealthCheck({ noCache: true, swaggerDocumentation: false })
  @ApiOperation({
    summary: 'Liveness probe',
    description:
      'Reports that the process is running and able to answer, and which ' +
      'release it is. Deliberately checks no dependency: a liveness probe that ' +
      'fails because the database is down invites a restart that cannot fix ' +
      'anything.',
  })
  @ApiOkResponse({
    description: 'The process is running',
    schema: {
      type: 'object',
      required: ['status', 'details', 'version'],
      properties: {
        status: { type: 'string', example: 'ok' },
        info: { type: 'object', example: {} },
        error: { type: 'object', example: {} },
        details: { type: 'object', example: {} },
        version: {
          type: 'string',
          example: 'v1.0.0',
          description:
            'The release tag this build is; `dev` outside a release build. ' +
            'The deploy workflow waits for this to equal the version it ' +
            'deployed, which is how it tells the new container from the old.',
        },
      },
    },
  })
  async live(): Promise<LivenessResult> {
    const result = await this.health.check([]);
    return { ...result, version: this.version };
  }

  @Get('ready')
  @Public()
  @HealthCheck()
  @ApiOperation({
    summary: 'Readiness probe',
    description:
      'Reports whether the dependencies needed to serve traffic are reachable. ' +
      'Returns 503 with the failing dependency named when one is not.',
  })
  ready(): Promise<HealthCheckResult> {
    return this.health.check([
      () => this.database.isHealthy('database'),
      () => this.mail.isHealthy('smtp'),
    ]);
  }
}
