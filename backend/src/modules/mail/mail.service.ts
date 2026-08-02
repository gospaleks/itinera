import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { createTransport, type Transporter } from 'nodemailer';
// @types/nodemailer still tracks the v8 line, and an unparameterised
// `createTransport` there yields `any` for the send result. Naming the SMTP
// result type restores `messageId` and keeps the strict lint rules meaningful.
import type SMTPTransport from 'nodemailer/lib/smtp-transport';

import { loadConfiguration } from '../../config';
import type { EmailContent } from './templates';

/**
 * Masks the local part of an address before it reaches a log line.
 *
 * The domain is kept because that is what is useful when delivery is failing;
 * the mailbox itself is personal data that a demo has no reason to accumulate
 * in log files.
 */
function maskEmail(address: string): string {
  const at = address.lastIndexOf('@');
  if (at <= 0) {
    return '***';
  }

  const local = address.slice(0, at);
  const domain = address.slice(at);
  const head = local.slice(0, 1);

  return `${head}***${domain}`;
}

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly transporter: Transporter<SMTPTransport.SentMessageInfo>;
  private readonly from: { name: string; address: string };

  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(MailService.name);

    const { mail } = loadConfiguration();

    this.from = { name: mail.fromName, address: mail.fromAddress };

    // The application always speaks SMTP — only the host and port differ
    // between Mailpit and the real mailbox — so the code path exercised in
    // development is the one that runs in production.
    const options: SMTPTransport.Options = {
      host: mail.host,
      port: mail.port,
      secure: mail.secure,
      // Mailpit accepts unauthenticated SMTP; credentials appear only when the
      // environment supplies them.
      auth: mail.user ? { user: mail.user, pass: mail.password } : undefined,
      // Bounded, because these timeouts are what the readiness probe waits on.
      // Without them an SMTP host that accepts a connection and then goes quiet
      // would hang /health/ready rather than fail it.
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 10_000,
    };

    this.transporter = createTransport(options);
  }

  /**
   * Sends one message. **Never throws.**
   *
   * A failed verification email must not fail the registration that triggered
   * it: the account exists, the user can ask for another, and turning a mail
   * outage into a 500 would lose the account instead. Callers get a boolean
   * they are free to ignore; the reason is in the log either way.
   */
  async send(to: string, content: EmailContent): Promise<boolean> {
    try {
      const info = await this.transporter.sendMail({
        from: this.from,
        to,
        subject: content.subject,
        html: content.html,
        text: content.text,
      });

      this.logger.info(
        {
          to: maskEmail(to),
          subject: content.subject,
          messageId: info.messageId,
        },
        'mail.sent',
      );
      return true;
    } catch (error) {
      this.logger.error(
        { err: error, to: maskEmail(to), subject: content.subject },
        'mail.send.failed',
      );
      return false;
    }
  }

  /**
   * Opens a connection and greets the server. Throws if that fails — the
   * readiness indicator is the one caller that wants to know.
   *
   * Deliberately not called at startup: an unreachable SMTP host must not stop
   * the API from booting, and readiness already reports it continuously.
   */
  async verifyConnection(): Promise<void> {
    await this.transporter.verify();
  }

  onModuleDestroy(): void {
    this.transporter.close();
  }
}
