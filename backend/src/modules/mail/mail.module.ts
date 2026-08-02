import { Module } from '@nestjs/common';

import { MailService } from './mail.service';

/**
 * A leaf module: it depends on nothing but configuration, and anything may
 * depend on it (docs/01-architecture.md §3.2). Not global — modules that send
 * mail import it explicitly, so the dependency is visible in their metadata.
 */
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
