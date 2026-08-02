/**
 * The shared shell every email is rendered into.
 *
 * Constraints, all deliberate (docs/02-tech-stack.md §3.3):
 * - inline styles only — Gmail strips `<style>` blocks, and there is no build
 *   step that could inline them for us
 * - a single-column table layout, because Outlook still renders with Word and
 *   ignores most of flexbox and grid
 * - 600 px maximum, the width every desktop client shows without scrolling
 * - no images, no web fonts, no external CSS: nothing to block, nothing to fail
 *   to load, and no tracking surface
 */

/** The subject, HTML part and plain-text part of one message. */
export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

const BORDER = '#e5e7eb';
const TEXT = '#111827';
const MUTED = '#6b7280';
const ACCENT = '#1f6feb';

/** Escapes user-controlled values so a display name cannot inject markup. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * A call-to-action rendered as a button **and** as copyable text beneath it.
 *
 * The visible URL is not redundant: clients that strip or rewrite links, and
 * users who do not trust a button in an email, both need the address itself.
 */
export function actionButton(url: string, label: string): string {
  const safeUrl = escapeHtml(url);

  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">
      <tr>
        <td style="background-color:${ACCENT};border-radius:6px;">
          <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;">${escapeHtml(label)}</a>
        </td>
      </tr>
    </table>
    <p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:${MUTED};">
      Or paste this link into your browser:
    </p>
    <p style="margin:0 0 24px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;word-break:break-all;">
      <a href="${safeUrl}" style="color:${ACCENT};">${safeUrl}</a>
    </p>`;
}

export function paragraph(html: string): string {
  return `<p style="margin:0 0 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:24px;color:${TEXT};">${html}</p>`;
}

/**
 * Wraps a body fragment in the shell.
 *
 * `previewText` is the line most clients show next to the subject in the inbox
 * list. It is hidden in the body itself; without it the client picks the first
 * visible words instead, which is usually the greeting.
 */
export function wrapLayout(bodyHtml: string, previewText: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Itinera</title>
</head>
<body style="margin:0;padding:0;background-color:#f9fafb;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(previewText)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#f9fafb;padding:32px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid ${BORDER};border-radius:8px;">
        <tr>
          <td style="padding:32px 32px 8px;">
            <p style="margin:0 0 24px;font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;color:${TEXT};">Itinera</p>
            ${bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="padding:8px 32px 28px;border-top:1px solid ${BORDER};">
            <p style="margin:16px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:${MUTED};">
              This is an automated message from Itinera. Replies to this address are not read.
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/** The plain-text counterpart of the shell footer. */
export function wrapText(body: string): string {
  return `${body.trim()}\n\n—\nThis is an automated message from Itinera. Replies to this address are not read.\n`;
}
