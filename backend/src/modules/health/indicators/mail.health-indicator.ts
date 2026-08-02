import { Injectable } from '@nestjs/common';
import {
  type HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { PinoLogger } from 'nestjs-pino';

import { MailService } from '../../mail';

@Injectable()
export class MailHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly mail: MailService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(MailHealthIndicator.name);
  }

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);

    try {
      await this.mail.verifyConnection();
      return indicator.up();
    } catch (error) {
      // Same rule as the database indicator: the readiness route is public, and
      // an SMTP error carries the host, port and sometimes the username.
      this.logger.error({ err: error }, 'health.mail.unreachable');
      return indicator.down({ message: 'unreachable' });
    }
  }
}
