import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  type HealthCheckResult,
  HealthCheckService,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';

import { Public } from '../../common';
import { DatabaseHealthIndicator } from './indicators/database.health-indicator';
import { MailHealthIndicator } from './indicators/mail.health-indicator';

@ApiTags('health')
// An orchestrator polls these on a fixed schedule and reads a 429 as a failing
// dependency. A rate-limited probe would report the application unhealthy for
// being watched, which is the opposite of what a probe is for.
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
    private readonly mail: MailHealthIndicator,
  ) {}

  @Get('live')
  @Public()
  @HealthCheck()
  @ApiOperation({
    summary: 'Liveness probe',
    description:
      'Reports that the process is running and able to answer. Deliberately ' +
      'checks no dependency: a liveness probe that fails because the database ' +
      'is down invites a restart that cannot fix anything.',
  })
  live(): Promise<HealthCheckResult> {
    return this.health.check([]);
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
