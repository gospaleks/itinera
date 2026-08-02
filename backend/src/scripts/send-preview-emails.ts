import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module';
import { loadConfiguration } from '../config';
import {
  MailService,
  passwordChangedTemplate,
  passwordResetTemplate,
  verifyEmailTemplate,
} from '../modules/mail';

/**
 * Sends one of every transactional email so the rendering can be inspected in
 * Mailpit at http://localhost:8025.
 *
 * A script rather than a route: a route would be a live endpoint that sends
 * mail to an address of the caller's choosing, and it would then have to be
 * remembered and removed before the demo. This has no HTTP surface at all.
 *
 *   npm run mail:preview -- someone@example.com
 */
async function sendPreviewEmails(): Promise<void> {
  const config = loadConfiguration();

  if (config.app.isProduction) {
    throw new Error(
      'Refusing to send preview emails with NODE_ENV=production.',
    );
  }

  const recipient = process.argv[2] ?? 'preview@itinera.test';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['warn', 'error'],
  });

  try {
    const mail = app.get(MailService);
    const { frontendUrl } = config.app;
    const sampleToken = 'preview-token-not-a-real-one';

    const messages = [
      verifyEmailTemplate({
        displayName: 'Aleksandar',
        verifyUrl: `${frontendUrl}/verify-email?token=${sampleToken}`,
        expiresInHours: config.tokens.emailVerificationTtlHours,
      }),
      passwordResetTemplate({
        displayName: 'Aleksandar',
        resetUrl: `${frontendUrl}/reset-password?token=${sampleToken}`,
        expiresInMinutes: config.tokens.passwordResetTtlMinutes,
      }),
      passwordChangedTemplate({
        displayName: 'Aleksandar',
        changedAt: new Date(),
      }),
    ];

    for (const message of messages) {
      const sent = await mail.send(recipient, message);
      process.stdout.write(
        `${sent ? 'sent   ' : 'FAILED '} ${message.subject}\n`,
      );
    }

    process.stdout.write(
      `\nOpen http://localhost:8025 to inspect them (recipient: ${recipient}).\n`,
    );
  } finally {
    await app.close();
  }
}

sendPreviewEmails().catch((error: unknown) => {
  process.stderr.write(`Preview failed: ${String(error)}\n`);
  process.exitCode = 1;
});
