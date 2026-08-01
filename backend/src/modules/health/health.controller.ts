import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  type HealthCheckResult,
  HealthCheckService,
} from '@nestjs/terminus';

import { Public } from '../../common';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthCheckService) {}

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
      'Reports whether the dependencies needed to serve traffic are reachable.',
  })
  ready(): Promise<HealthCheckResult> {
    // Stage 1 has no dependencies to check yet. The database indicator is added
    // in stage 2 and the SMTP indicator in stage 3; until then this reports
    // ready unconditionally, which is honest only because nothing is wired up.
    return this.health.check([]);
  }
}
