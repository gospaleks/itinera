import request from 'supertest';
import type { App } from 'supertest/types';

import { loadConfiguration } from '../src/config';
import {
  deleteMessagesTo,
  extractPasswordResetToken,
  messageCountTo,
  waitForMessagesTo,
} from './support/mailpit';
import {
  cookieValue,
  createTestApp,
  extractCookie,
  uniqueEmail,
  type TestApp,
} from './support/test-app';

const PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'a completely different passphrase';

interface SessionBody {
  accessToken: string;
  user: { id: string; email: string; emailVerified: boolean };
}

/**
 * Password recovery as a user meets it: ask for a link, read the mail that was
 * really sent, follow the token that was really in it.
 *
 * The reset token is never asked of a service. It exists in readable form only
 * inside the email, so parsing it back out of Mailpit is the only way to prove
 * the link works end to end — the same rule the verification spec follows
 * (docs/plans/01, stage 6).
 */
describe('Password recovery (e2e)', () => {
  let context: TestApp;
  let server: App;

  const addresses: string[] = [];

  /** Registers an account and returns its session plus its refresh cookie. */
  const register = async (prefix = 'reset') => {
    const email = uniqueEmail(prefix);
    addresses.push(email);

    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Recovery E2E' });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    const cookie = extractCookie(response, 'refresh_token');
    expect(cookie).toBeDefined();

    return { email, body, refreshCookie: cookieValue(cookie!) };
  };

  /** Asks for a reset link and returns the token out of the delivered message. */
  const requestReset = async (email: string, expectedMessages: number) => {
    await request(server)
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(204);

    const messages = await waitForMessagesTo(email, expectedMessages);
    const reset = messages.find(
      (message) => message.subject === 'Reset your password',
    );

    expect(reset).toBeDefined();
    return extractPasswordResetToken(reset!);
  };

  const login = (email: string, password: string) =>
    request(server).post('/api/v1/auth/login').send({ email, password });

  beforeAll(async () => {
    context = await createTestApp();
    server = context.app.getHttpServer();
  });

  afterAll(async () => {
    for (const address of addresses) {
      await deleteMessagesTo(address);
    }

    await context.close();
  });

  describe('POST /auth/forgot-password', () => {
    it('emails a link pointing at the frontend reset route', async () => {
      const { email } = await register();
      const { app } = loadConfiguration();

      await request(server)
        .post('/api/v1/auth/forgot-password')
        .send({ email })
        .expect(204);

      // Two messages: the verification mail from registration, then this one.
      const messages = await waitForMessagesTo(email, 2);
      const reset = messages.find(
        (message) => message.subject === 'Reset your password',
      );

      expect(reset).toBeDefined();
      expect(reset!.text).toContain(`${app.frontendUrl}/reset-password?token=`);
      expect(reset!.html).toContain(`${app.frontendUrl}/reset-password?token=`);
      expect(extractPasswordResetToken(reset!)).toEqual(expect.any(String));
    });

    it('answers 204 and sends nothing for an address with no account', async () => {
      const unknown = uniqueEmail('nobody');
      addresses.push(unknown);

      await request(server)
        .post('/api/v1/auth/forgot-password')
        .send({ email: unknown })
        .expect(204);

      // The dispatch is unawaited, so a hit would not have arrived by now
      // either — but a miss has nothing to dispatch at all, and the only honest
      // assertion is that the mailbox stays empty after a wait long enough for
      // a real send to have landed.
      await new Promise((resolve) => setTimeout(resolve, 500));
      await expect(messageCountTo(unknown)).resolves.toBe(0);
    });

    it('answers the same for a known and an unknown address', async () => {
      const { email } = await register();
      const unknown = uniqueEmail('nobody');
      addresses.push(unknown);

      const hit = await request(server)
        .post('/api/v1/auth/forgot-password')
        .send({ email });
      const miss = await request(server)
        .post('/api/v1/auth/forgot-password')
        .send({ email: unknown });

      // Status, body and headers all identical. Nothing in the response
      // distinguishes an address that has an account from one that does not
      // (docs/04-api-contract.md §3.9).
      expect(miss.status).toBe(hit.status);
      expect(miss.body).toEqual(hit.body);
      expect(miss.headers['set-cookie']).toBeUndefined();
      expect(hit.headers['set-cookie']).toBeUndefined();
    });

    it('rejects a malformed address as a validation failure', async () => {
      const response = await request(server)
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'not-an-address' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });

    it('retires the previous link when asked twice', async () => {
      const { email } = await register();

      const first = await requestReset(email, 2);
      await request(server)
        .post('/api/v1/auth/forgot-password')
        .send({ email })
        .expect(204);
      await waitForMessagesTo(email, 3);

      const stale = await request(server)
        .post('/api/v1/auth/reset-password')
        .send({ token: first, newPassword: NEW_PASSWORD });

      expect(stale.status).toBe(400);
      expect(stale.body).toMatchObject({ code: 'INVALID_TOKEN' });
    });
  });

  describe('POST /auth/reset-password', () => {
    it('completes the whole recovery loop', async () => {
      const { email, body, refreshCookie } = await register();
      const token = await requestReset(email, 2);

      const reset = await request(server)
        .post('/api/v1/auth/reset-password')
        .send({ token, newPassword: NEW_PASSWORD });

      expect(reset.status).toBe(204);
      // No tokens in the body and none in a cookie: a reset link must not be
      // convertible into a session (docs/plans/01, stage 5).
      expect(reset.body).toEqual({});
      expect(reset.text).toBe('');
      const cleared = extractCookie(reset, 'refresh_token');
      expect(cleared).toBeDefined();
      expect(cookieValue(cleared!)).toBe('refresh_token=');

      // The old password is gone and the new one works.
      const withOld = await login(email, PASSWORD);
      expect(withOld.status).toBe(401);
      expect(withOld.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
      await expect(login(email, NEW_PASSWORD)).resolves.toMatchObject({
        status: 200,
      });

      // Every session that existed before the reset is dead.
      const stale = await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie);
      expect(stale.status).toBe(401);
      expect(stale.body).toMatchObject({ code: 'INVALID_REFRESH_TOKEN' });

      // Redeeming the link proved control of the mailbox, so the address counts
      // as confirmed without the verification link ever being opened.
      const signedIn = (await login(email, NEW_PASSWORD)).body as SessionBody;
      const me = await request(server)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${signedIn.accessToken}`);

      expect(me.status).toBe(200);
      expect(me.body).toMatchObject({ emailVerified: true });

      // The access token issued at registration outlives the reset by design —
      // ADR-0001. Asserted so the decision is visible rather than assumed.
      await request(server)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(200);
    });

    it('sends the confirmation email', async () => {
      const { email } = await register();
      const token = await requestReset(email, 2);

      await request(server)
        .post('/api/v1/auth/reset-password')
        .send({ token, newPassword: NEW_PASSWORD })
        .expect(204);

      const messages = await waitForMessagesTo(email, 3);
      const confirmation = messages.find(
        (message) => message.subject === 'Your password was changed',
      );

      expect(confirmation).toBeDefined();
      // No link in it, on purpose: this is the message an attacker who has just
      // taken over an account cannot prevent, so it must not itself be a way to
      // act.
      expect(confirmation!.text).not.toContain('/reset-password?token=');
    });

    it('rejects the same token a second time', async () => {
      const { email } = await register();
      const token = await requestReset(email, 2);

      await request(server)
        .post('/api/v1/auth/reset-password')
        .send({ token, newPassword: NEW_PASSWORD })
        .expect(204);

      const replay = await request(server)
        .post('/api/v1/auth/reset-password')
        .send({ token, newPassword: 'yet another passphrase entirely' });

      expect(replay.status).toBe(400);
      expect(replay.body).toMatchObject({ code: 'INVALID_TOKEN' });
      // The second attempt failed without undoing the first.
      await expect(login(email, NEW_PASSWORD)).resolves.toMatchObject({
        status: 200,
      });
    });

    it('rejects an unknown token with the same code', async () => {
      const response = await request(server)
        .post('/api/v1/auth/reset-password')
        .send({
          token: 'not-a-token-anyone-ever-issued',
          newPassword: NEW_PASSWORD,
        });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'INVALID_TOKEN' });
    });

    it('rejects a password below the minimum length', async () => {
      const response = await request(server)
        .post('/api/v1/auth/reset-password')
        .send({ token: 'irrelevant', newPassword: 'short' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });
  });

  describe('POST /auth/change-password', () => {
    it('requires authentication', async () => {
      const response = await request(server)
        .post('/api/v1/auth/change-password')
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });

    it('rejects a wrong current password without changing anything', async () => {
      const { email, body } = await register('change');

      const response = await request(server)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({
          currentPassword: 'not the current password',
          newPassword: NEW_PASSWORD,
        });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
      await expect(login(email, PASSWORD)).resolves.toMatchObject({
        status: 200,
      });
    });

    it('keeps this session alive and signs the other devices out', async () => {
      const { email, body, refreshCookie } = await register('change');

      // A second device: a separate login, so a separate refresh token.
      const other = await login(email, PASSWORD);
      const otherCookie = extractCookie(other, 'refresh_token');
      expect(otherCookie).toBeDefined();

      const changed = await request(server)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .set('Cookie', refreshCookie)
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

      expect(changed.status).toBe(204);
      // This session is untouched — no cookie is set and none is cleared.
      expect(changed.headers['set-cookie']).toBeUndefined();

      const otherRefresh = await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieValue(otherCookie!));
      expect(otherRefresh.status).toBe(401);
      expect(otherRefresh.body).toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });

      // Asserted last, because a successful refresh rotates the cookie.
      await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie)
        .expect(200);

      await expect(login(email, NEW_PASSWORD)).resolves.toMatchObject({
        status: 200,
      });
    });

    it('sends the confirmation email', async () => {
      const { email, body, refreshCookie } = await register('change');

      await request(server)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .set('Cookie', refreshCookie)
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
        .expect(204);

      const messages = await waitForMessagesTo(email, 2);
      const confirmation = messages.find(
        (message) => message.subject === 'Your password was changed',
      );

      expect(confirmation).toBeDefined();
    });

    it('rejects a new password below the minimum length', async () => {
      const { body } = await register('change');

      const response = await request(server)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({ currentPassword: PASSWORD, newPassword: 'short' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });
  });
});
