import {
  type EmailContent,
  escapeHtml,
  paragraph,
  wrapLayout,
  wrapText,
} from './layout';

export interface PasswordChangedProps {
  displayName: string;
  changedAt: Date;
}

/**
 * Confirmation, sent after both `reset-password` and `change-password`.
 *
 * It carries no link on purpose. This message is the one an attacker who has
 * just taken over an account cannot prevent, so it must not itself be a way to
 * act — anyone who receives it unexpectedly should go to the site directly, not
 * follow a button in an email about a password they did not change.
 *
 * The timestamp is UTC and explicitly labelled: a local-time string with no zone
 * is useless for deciding "was that me, an hour ago?".
 */
export function passwordChangedTemplate({
  displayName,
  changedAt,
}: PasswordChangedProps): EmailContent {
  const timestamp = `${changedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

  const html = wrapLayout(
    [
      paragraph(`Hi ${escapeHtml(displayName)},`),
      paragraph(
        `Your Itinera password was changed on ${escapeHtml(timestamp)}.`,
      ),
      paragraph('Any other devices that were signed in have been signed out.'),
      paragraph(
        "If you didn't do this, reset your password immediately and review " +
          'your account.',
      ),
    ].join('\n'),
    'Your Itinera password was changed.',
  );

  const text = wrapText(`Hi ${displayName},

Your Itinera password was changed on ${timestamp}.

Any other devices that were signed in have been signed out.

If you didn't do this, reset your password immediately and review your account.`);

  return { subject: 'Your password was changed', html, text };
}
