import {
  actionButton,
  type EmailContent,
  escapeHtml,
  paragraph,
  wrapLayout,
  wrapText,
} from './layout';

export interface VerifyEmailProps {
  displayName: string;
  verifyUrl: string;
  expiresInHours: number;
}

/**
 * Sent at registration, and again on request.
 *
 * The copy says verification is optional because it is: no endpoint is gated on
 * `email_verified` (docs/plans/01, stage 6). Implying otherwise would be a
 * promise the API does not keep.
 */
export function verifyEmailTemplate({
  displayName,
  verifyUrl,
  expiresInHours,
}: VerifyEmailProps): EmailContent {
  const hours = expiresInHours === 1 ? '1 hour' : `${expiresInHours} hours`;

  const html = wrapLayout(
    [
      paragraph(`Hi ${escapeHtml(displayName)},`),
      paragraph(
        'Confirm this address to finish setting up your Itinera account. ' +
          'Verification is optional — you can keep using Itinera without it.',
      ),
      actionButton(verifyUrl, 'Verify email address'),
      paragraph(`This link expires in ${hours} and can be used once.`),
      paragraph(
        "If you didn't create an Itinera account, you can ignore this message.",
      ),
    ].join('\n'),
    'Confirm your email address for Itinera.',
  );

  const text = wrapText(`Hi ${displayName},

Confirm this address to finish setting up your Itinera account.
Verification is optional — you can keep using Itinera without it.

Verify your email address:
${verifyUrl}

This link expires in ${hours} and can be used once.

If you didn't create an Itinera account, you can ignore this message.`);

  return { subject: 'Verify your email address', html, text };
}
