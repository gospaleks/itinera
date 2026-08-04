import request from 'supertest';
import type { App } from 'supertest/types';

import { loadConfiguration } from '../src/config';
import {
  deleteMessagesTo,
  extractVerificationToken,
  messageCountTo,
  waitForMessagesTo,
} from './support/mailpit';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

const PASSWORD = 'correct horse battery staple';

interface SessionBody {
  accessToken: string;
  user: { id: string; email: string; emailVerified: boolean };
}

/**
 * The whole verification loop as a user meets it: register, read the mail that
 * was really sent, follow the link that was really in it.
 *
 * Nothing here asks a service for a token. That is the point — the token only
 * exists in readable form inside the email, so parsing it back out is the only
 * way to prove the link works end to end (docs/plans/01, stage 6).
 */
describe('Email verification (e2e)', () => {
  let context: TestApp;
  let server: App;

  const addresses: string[] = [];

  /** Registers, then waits for the verification email and returns its token. */
  const registerAndVerifyMail = async () => {
    const email = uniqueEmail('verify');
    addresses.push(email);

    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Verify E2E' });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    const [message] = await waitForMessagesTo(email);

    return { email, body, message: message! };
  };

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

  describe('the emailed link', () => {
    it('arrives in Mailpit and points at the frontend verify route', async () => {
      const { message } = await registerAndVerifyMail();
      const { app } = loadConfiguration();

      expect(message.subject).toBe('Verify your email address');
      // The frontend does not exist yet; the link is built for it anyway, so
      // nothing changes when it does (docs/plans/01, stage 6, task 3).
      expect(message.text).toContain(`${app.frontendUrl}/verify-email?token=`);
      expect(message.html).toContain(`${app.frontendUrl}/verify-email?token=`);
      expect(extractVerificationToken(message)).toEqual(expect.any(String));
    });
  });

  describe('POST /auth/verify-email', () => {
    it('confirms the address, and GET /users/me agrees', async () => {
      const { body, message } = await registerAndVerifyMail();
      const token = extractVerificationToken(message);

      const verify = await request(server)
        .post('/api/v1/auth/verify-email')
        .send({ token });

      expect(verify.status).toBe(200);
      expect(verify.body).toEqual({ emailVerified: true });
      // The route is public and reached from an emailed link — it must not
      // answer with anything else about the account, and must not mint a
      // session out of a link.
      expect(verify.headers['set-cookie']).toBeUndefined();

      const me = await request(server)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${body.accessToken}`);

      expect(me.status).toBe(200);
      expect(me.body).toMatchObject({ emailVerified: true });
    });

    it('rejects the same token a second time', async () => {
      const { message } = await registerAndVerifyMail();
      const token = extractVerificationToken(message);

      await request(server)
        .post('/api/v1/auth/verify-email')
        .send({ token })
        .expect(200);

      const replay = await request(server)
        .post('/api/v1/auth/verify-email')
        .send({ token });

      expect(replay.status).toBe(400);
      expect(replay.body).toMatchObject({ code: 'INVALID_TOKEN' });
    });

    it('rejects an unknown token with the same code', async () => {
      const response = await request(server)
        .post('/api/v1/auth/verify-email')
        .send({ token: 'not-a-token-anyone-ever-issued' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'INVALID_TOKEN' });
    });

    it('rejects a missing token as a validation failure', async () => {
      const response = await request(server)
        .post('/api/v1/auth/verify-email')
        .send({});

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });
  });

  describe('POST /auth/resend-verification', () => {
    it('requires authentication', async () => {
      const response = await request(server).post(
        '/api/v1/auth/resend-verification',
      );

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });

    it('sends a second link and kills the first', async () => {
      const { email, body, message } = await registerAndVerifyMail();
      const firstToken = extractVerificationToken(message);

      await request(server)
        .post('/api/v1/auth/resend-verification')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(204);

      const messages = await waitForMessagesTo(email, 2);
      const secondToken = extractVerificationToken(messages[0]!);
      expect(secondToken).not.toBe(firstToken);

      const stale = await request(server)
        .post('/api/v1/auth/verify-email')
        .send({ token: firstToken });

      expect(stale.status).toBe(400);
      expect(stale.body).toMatchObject({ code: 'INVALID_TOKEN' });

      await request(server)
        .post('/api/v1/auth/verify-email')
        .send({ token: secondToken })
        .expect(200);
    });

    it('answers 204 and sends nothing when the address is already verified', async () => {
      const { email, body, message } = await registerAndVerifyMail();

      await request(server)
        .post('/api/v1/auth/verify-email')
        .send({ token: extractVerificationToken(message) })
        .expect(200);

      await request(server)
        .post('/api/v1/auth/resend-verification')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(204);

      // `resendVerification` awaits its dispatch, so by the time the 204 lands
      // any mail it was going to send has already been sent. Counting is safe
      // without a wait.
      await expect(messageCountTo(email)).resolves.toBe(1);
    });
  });
});
