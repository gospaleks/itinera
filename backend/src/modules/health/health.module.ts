import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

import { MailModule } from '../mail';
import { HealthController } from './health.controller';
import { DatabaseHealthIndicator } from './indicators/database.health-indicator';
import { MailHealthIndicator } from './indicators/mail.health-indicator';

@Module({
  imports: [TerminusModule, MailModule],
  controllers: [HealthController],
  providers: [DatabaseHealthIndicator, MailHealthIndicator],
})
export class HealthModule {}
