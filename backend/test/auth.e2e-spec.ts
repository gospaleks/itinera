import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';

import { schema } from '../src/database';
import {
  cookieValue,
  createTestApp,
  extractCookie,
  uniqueEmail,
  type TestApp,
} from './support/test-app';

const { travelProfiles } = schema;

const REFRESH_COOKIE = 'refresh_token';
const PASSWORD = 'correct horse battery staple';

interface SessionBody {
  accessToken: string;
  expiresIn: number;
  user: { id: string; email: string; lastLoginAt: string | null };
}

describe('Auth (e2e)', () => {
  let context: TestApp;
  let server: App;

  const register = async (email = uniqueEmail()) => {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'E2E User' });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    const setCookie = extractCookie(response, REFRESH_COOKIE);
    expect(setCookie).toBeDefined();

    return { response, body, email, refreshCookie: cookieValue(setCookie!) };
  };

  beforeAll(async () => {
    context = await createTestApp();
    server = context.app.getHttpServer();
  });

  afterAll(async () => {
    await context.close();
  });

  describe('POST /auth/register', () => {
    it('creates an account, returns a session, and sets the refresh cookie', async () => {
      const { response, body, email } = await register();

      expect(body.accessToken).toEqual(expect.any(String));
      expect(body.expiresIn).toBeGreaterThan(0);
      expect(body.user).toMatchObject({
        email,
        displayName: 'E2E User',
        emailVerified: false,
        avatarUrl: null,
        lastLoginAt: null,
      });

      const setCookie = extractCookie(response, REFRESH_COOKIE)!;
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('SameSite=Strict');
      // Wide enough for logout to clear it, narrow enough that it is not sent
      // with ordinary API calls (docs/01-architecture.md §4.1).
      expect(setCookie).toContain('Path=/api/v1/auth');
      expect(setCookie).toMatch(/Max-Age=\d+/);
    });

    it('creates the empty travel profile in the same transaction', async () => {
      const { body } = await register();

      const [profile] = await context.db
        .select()
        .from(travelProfiles)
        .where(eq(travelProfiles.userId, body.user.id))
        .limit(1);

      expect(profile).toBeDefined();
      expect(profile?.preferences).toEqual({});
    });

    // The DoD item, asserted on the raw text rather than on parsed fields, so a
    // hash nested anywhere in the body cannot hide from the assertion.
    it('leaks no password material anywhere in the response', async () => {
      const { response } = await register();
      const raw = JSON.stringify(response.body);

      expect(raw).not.toContain('passwordHash');
      expect(raw).not.toContain('password_hash');
      expect(raw).not.toContain('argon2');
      expect(raw).not.toContain(PASSWORD);
    });

    it('rejects a duplicate email with EMAIL_ALREADY_REGISTERED', async () => {
      const { email } = await register();

      const response = await request(server)
        .post('/api/v1/auth/register')
        .send({ email, password: PASSWORD, displayName: 'Someone Else' });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'EMAIL_ALREADY_REGISTERED' });
    });

    it('rejects a short password, naming the field', async () => {
      const response = await request(server)
        .post('/api/v1/auth/register')
        .send({
          email: uniqueEmail(),
          password: 'tooshort',
          displayName: 'E2E User',
        });

      const body = response.body as {
        code: string;
        details?: { field: string }[];
      };

      expect(response.status).toBe(400);
      expect(body.code).toBe('VALIDATION_FAILED');
      expect(body.details?.map((detail) => detail.field)).toContain('password');
    });
  });

  describe('GET /users/me', () => {
    it('returns the caller for a valid bearer token', async () => {
      const { body } = await register();

      const response = await request(server)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${body.accessToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: body.user.id });
      expect(JSON.stringify(response.body)).not.toContain('password');
    });

    // Deny by default: this route carries no @Public(), and the global guard is
    // what makes that mean something (docs/03-backend-conventions.md §5.1).
    it('returns UNAUTHENTICATED without a token', async () => {
      const response = await request(server).get('/api/v1/users/me');

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });

    it('returns UNAUTHENTICATED for a forged token', async () => {
      const response = await request(server)
        .get('/api/v1/users/me')
        .set('Authorization', 'Bearer not.a.jwt');

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  describe('PATCH /users/me', () => {
    it('patches the display name and leaves the email alone', async () => {
      const { body, email } = await register();

      const response = await request(server)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({ displayName: 'Renamed' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ displayName: 'Renamed', email });
    });

    it('rejects an empty patch rather than issuing a no-column UPDATE', async () => {
      const { body } = await register();

      const response = await request(server)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({});

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });
  });

  describe('POST /auth/refresh', () => {
    it('returns a usable access token and a fresh cookie, without a user', async () => {
      const { refreshCookie } = await register();

      const response = await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie);

      const tokens = response.body as SessionBody;

      expect(response.status).toBe(200);
      expect(typeof tokens.accessToken).toBe('string');
      expect(tokens.expiresIn).toBeGreaterThan(0);
      // Refresh answers with tokens only — the client already knows the user.
      expect(response.body).not.toHaveProperty('user');

      // Note the access token is *not* asserted to differ from the previous
      // one: within the same second it is byte-identical, because it carries
      // only `{ sub, email, iat, exp }` and needs no `jti`. Nothing is stored
      // against it, so two identical access tokens are one access token. The
      // refresh token does carry a `jti`, and the cookie below is the rotation
      // that actually matters.
      const rotated = extractCookie(response, REFRESH_COOKIE);
      expect(rotated).toBeDefined();
      expect(cookieValue(rotated!)).not.toBe(refreshCookie);

      await request(server)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${tokens.accessToken}`)
        .expect(200);
    });

    // Rotation is observable, which is the point: the presented token is dead
    // when refresh returns, whether or not the response reached the client.
    it('invalidates the cookie it was given', async () => {
      const { refreshCookie } = await register();

      await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie)
        .expect(200);

      const replay = await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie);

      expect(replay.status).toBe(401);
      expect(replay.body).toMatchObject({ code: 'INVALID_REFRESH_TOKEN' });
    });

    it('treats replay as theft and ends the whole family', async () => {
      const { refreshCookie: first } = await register();

      const rotated = await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', first)
        .expect(200);

      const second = cookieValue(extractCookie(rotated, REFRESH_COOKIE)!);

      // Replaying the spent token is the signal: the legitimate holder and the
      // thief cannot both have it.
      await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', first)
        .expect(401);

      // The replacement, which was live a moment ago, is now dead too.
      const afterRevocation = await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', second);

      expect(afterRevocation.status).toBe(401);
      expect(afterRevocation.body).toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });
    });

    it('rejects a request with no cookie at all', async () => {
      const response = await request(server).post('/api/v1/auth/refresh');

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'INVALID_REFRESH_TOKEN' });
    });
  });

  describe('POST /auth/login', () => {
    it('signs in and records lastLoginAt', async () => {
      const { email } = await register();

      const response = await request(server)
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD });

      expect(response.status).toBe(200);
      expect((response.body as SessionBody).user.lastLoginAt).not.toBeNull();
      expect(extractCookie(response, REFRESH_COOKIE)).toBeDefined();
      expect(JSON.stringify(response.body)).not.toContain('argon2');
    });

    // The database can only ever hold a lower-case address, so normalisation at
    // the boundary is what makes this work. A guard consuming the raw body
    // instead of the parsed one would break exactly here.
    it('accepts a mixed-case, padded email', async () => {
      const { email } = await register();

      const response = await request(server)
        .post('/api/v1/auth/login')
        .send({ email: `  ${email.toUpperCase()}  `, password: PASSWORD });

      expect(response.status).toBe(200);
    });

    it('answers INVALID_CREDENTIALS for a wrong password', async () => {
      const { email } = await register();

      const response = await request(server)
        .post('/api/v1/auth/login')
        .send({ email, password: 'not the right password' });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    });

    it('answers INVALID_CREDENTIALS for an unknown email, indistinguishably', async () => {
      const response = await request(server)
        .post('/api/v1/auth/login')
        .send({ email: uniqueEmail(), password: PASSWORD });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes the presented token and clears the cookie', async () => {
      const { refreshCookie } = await register();

      const response = await request(server)
        .post('/api/v1/auth/logout')
        .set('Cookie', refreshCookie);

      expect(response.status).toBe(204);
      // The clearing cookie must carry the same Path, or the browser keeps the
      // original and logout only appears to have worked.
      expect(extractCookie(response, REFRESH_COOKIE)).toContain(
        'Path=/api/v1/auth',
      );

      await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie)
        .expect(401);
    });

    // Idempotent by contract (docs/04-api-contract.md §3.5), which is why the
    // route takes no guard that could 401.
    it('answers 204 with no cookie', async () => {
      await request(server).post('/api/v1/auth/logout').expect(204);
    });

    it('answers 204 for a cookie that was never issued', async () => {
      await request(server)
        .post('/api/v1/auth/logout')
        .set('Cookie', `${REFRESH_COOKIE}=garbage`)
        .expect(204);
    });
  });

  describe('POST /auth/logout-all', () => {
    it('ends every session for the user', async () => {
      const { body, email, refreshCookie: first } = await register();

      const secondLogin = await request(server)
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD })
        .expect(200);

      const second = cookieValue(extractCookie(secondLogin, REFRESH_COOKIE)!);

      await request(server)
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(204);

      for (const cookie of [first, second]) {
        await request(server)
          .post('/api/v1/auth/refresh')
          .set('Cookie', cookie)
          .expect(401);
      }
    });

    it('requires a bearer token', async () => {
      const response = await request(server).post('/api/v1/auth/logout-all');

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });
});
