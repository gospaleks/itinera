/**
 * A reader for the mail the application actually sent.
 *
 * Mailpit is already a precondition of the suite — `/health/ready` probes its
 * SMTP port — and it exposes a REST API alongside the UI on 8025. Reading it is
 * what lets an e2e spec assert on the *emailed link* rather than on a token it
 * asked a service to mint: the plan's definition of done for stage 6 is
 * "registration produces a verification email with a working link", and issuing
 * the token directly would leave the interesting half of that unproven.
 *
 * `process.env` is read here and nowhere else in `test/`. The rule that confines
 * it to `src/config/` is about the application; the Mailpit *UI* port is not an
 * application setting — nothing in `src/` knows it exists — so it stays out of
 * `env.schema.ts` and `.env.example` (docs/03-backend-conventions.md §10).
 */
const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025';

/** Only the parts a spec asserts on. Mailpit returns considerably more. */
export interface MailpitMessage {
  id: string;
  subject: string;
  text: string;
  html: string;
}

interface SearchResponse {
  messages: { ID: string; Subject: string }[];
}

interface MessageResponse {
  Subject: string;
  Text: string;
  HTML: string;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${MAILPIT_URL}${path}`);

  if (!response.ok) {
    throw new Error(
      `Mailpit GET ${path} failed with ${response.status}. Is docker compose up?`,
    );
  }

  return (await response.json()) as T;
}

/** Message summaries for one recipient, newest first — Mailpit's own order. */
async function searchTo(address: string): Promise<{ ID: string }[]> {
  const query = encodeURIComponent(`to:${address}`);
  const { messages } = await getJson<SearchResponse>(
    `/api/v1/search?query=${query}`,
  );

  return messages;
}

async function fetchMessage(id: string): Promise<MailpitMessage> {
  const message = await getJson<MessageResponse>(`/api/v1/message/${id}`);

  return {
    id,
    subject: message.Subject,
    text: message.Text,
    html: message.HTML,
  };
}

export async function messageCountTo(address: string): Promise<number> {
  return (await searchTo(address)).length;
}

/**
 * Waits until `address` has at least `expected` messages and returns them all,
 * newest first.
 *
 * Polling rather than a fixed sleep, because `register` dispatches its email
 * **unawaited** — the 201 arrives before the SMTP conversation does, so there is
 * no response to synchronise on. The timeout is generous relative to the
 * measured sub-100 ms delivery into a local Mailpit; it exists to fail with a
 * readable message rather than to hang the suite.
 */
export async function waitForMessagesTo(
  address: string,
  expected = 1,
  timeoutMs = 5000,
): Promise<MailpitMessage[]> {
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    const summaries = await searchTo(address);

    if (summaries.length >= expected) {
      return Promise.all(summaries.map((summary) => fetchMessage(summary.ID)));
    }

    if (Date.now() >= deadline) {
      throw new Error(
        `Expected ${expected} message(s) for ${address} within ${timeoutMs}ms, saw ${summaries.length}`,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/**
 * Pulls the token out of the link the user would click.
 *
 * The plain-text part is the one parsed: every template carries the action URL
 * as copyable text precisely so it does not depend on HTML rendering
 * (docs/plans/01, stage 3), which makes it the more stable thing to assert on.
 *
 * `path` is the frontend route the link targets, which is what distinguishes the
 * two token flows — both carry `?token=`, and a spec that grabbed the first one
 * it saw would happily verify an email with a reset token and call it a pass.
 */
function extractTokenFromLink(message: MailpitMessage, path: string): string {
  const match = new RegExp(`/${path}\\?token=(\\S+)`).exec(message.text);

  if (!match?.[1]) {
    throw new Error(
      `No /${path} link in message "${message.subject}":\n${message.text}`,
    );
  }

  return decodeURIComponent(match[1]);
}

export function extractVerificationToken(message: MailpitMessage): string {
  return extractTokenFromLink(message, 'verify-email');
}

export function extractPasswordResetToken(message: MailpitMessage): string {
  return extractTokenFromLink(message, 'reset-password');
}

/**
 * Removes only this spec's messages.
 *
 * Targeted, not `DELETE /api/v1/messages` with an empty body — that wipes the
 * whole mailbox, including whatever a developer was looking at in the UI. Same
 * reasoning as the targeted row deletes in `test-app.ts`.
 */
export async function deleteMessagesTo(address: string): Promise<void> {
  const summaries = await searchTo(address);

  if (summaries.length === 0) {
    return;
  }

  await fetch(`${MAILPIT_URL}/api/v1/messages`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ IDs: summaries.map((summary) => summary.ID) }),
  });
}
