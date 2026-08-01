import { Injectable } from '@nestjs/common';
import {
  type HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { PinoLogger } from 'nestjs-pino';

import { DatabaseService } from '../../../database';

@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly database: DatabaseService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(DatabaseHealthIndicator.name);
  }

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);

    try {
      await this.database.ping();
      return indicator.up();
    } catch (error) {
      // The readiness route is public, and a driver error carries the host,
      // port and database name. The detail goes to the log; the response says
      // only that the dependency is unreachable.
      this.logger.error({ err: error }, 'health.database.unreachable');
      return indicator.down({ message: 'unreachable' });
    }
  }
}
