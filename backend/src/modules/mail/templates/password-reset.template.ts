import {
  actionButton,
  type EmailContent,
  escapeHtml,
  paragraph,
  wrapLayout,
  wrapText,
} from './layout';

export interface PasswordResetProps {
  displayName: string;
  resetUrl: string;
  expiresInMinutes: number;
}

/**
 * Sent by `forgot-password` when the account exists.
 *
 * Nothing here reveals whether an account was found — the endpoint answers 204
 * either way, and this message is only ever delivered to an address that has
 * one. The "if this wasn't you" line matters: receiving it unexpectedly is the
 * signal that someone else typed this address into the reset form.
 */
export function passwordResetTemplate({
  displayName,
  resetUrl,
  expiresInMinutes,
}: PasswordResetProps): EmailContent {
  const minutes =
    expiresInMinutes === 1 ? '1 minute' : `${expiresInMinutes} minutes`;

  const html = wrapLayout(
    [
      paragraph(`Hi ${escapeHtml(displayName)},`),
      paragraph('We received a request to reset your Itinera password.'),
      actionButton(resetUrl, 'Choose a new password'),
      paragraph(`This link expires in ${minutes} and can be used once.`),
      paragraph(
        "If you didn't request this, ignore this email — your password will " +
          'not change.',
      ),
    ].join('\n'),
    'Reset your Itinera password.',
  );

  const text = wrapText(`Hi ${displayName},

We received a request to reset your Itinera password.

Choose a new password:
${resetUrl}

This link expires in ${minutes} and can be used once.

If you didn't request this, ignore this email — your password will not change.`);

  return { subject: 'Reset your password', html, text };
}
