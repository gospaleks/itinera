import { and, eq } from 'drizzle-orm';

import { sha256Hex } from '../../../common';
import { schema } from '../../../database';
import { InvalidTokenException } from '../exceptions';
import { VerificationTokenService } from '../verification-token.service';
import { createAuthTestContext, type AuthTestContext } from './test-helpers';

const { verificationTokens } = schema;

describe('VerificationTokenService', () => {
  let context: AuthTestContext;
  let service: VerificationTokenService;
  let user: { id: string; email: string };

  const rowFor = async (raw: string) => {
    const [row] = await context.db
      .select()
      .from(verificationTokens)
      .where(eq(verificationTokens.tokenHash, sha256Hex(raw)))
      .limit(1);

    return row ?? null;
  };

  beforeAll(async () => {
    context = await createAuthTestContext();
    service = context.module.get(VerificationTokenService);
  });

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    user = await context.createUser();
  });

  it('returns a URL-safe token and stores only its hash', async () => {
    const raw = await service.issue(user.id, 'email_verification');

    // base64url, because the value goes into a link: no `+`, `/` or `=`.
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    // 32 bytes base64url-encoded.
    expect(raw).toHaveLength(43);

    const row = await rowFor(raw);
    expect(row?.tokenHash).toBe(sha256Hex(raw));
    expect(row?.userId).toBe(user.id);
    expect(row?.type).toBe('email_verification');
    expect(row?.usedAt).toBeNull();
  });

  it('applies the configured lifetime per type', async () => {
    const verification = await service.issue(user.id, 'email_verification');
    const reset = await service.issue(user.id, 'password_reset');

    const verificationRow = await rowFor(verification);
    const resetRow = await rowFor(reset);

    // 24 hours against 30 minutes: a reset link is the more dangerous of the
    // two and lives for a fraction of the time.
    expect(resetRow?.expiresAt.getTime()).toBeLessThan(
      verificationRow?.expiresAt.getTime() ?? 0,
    );
  });

  it('redeems once and returns the owner', async () => {
    const raw = await service.issue(user.id, 'email_verification');

    await expect(service.redeem(raw, 'email_verification')).resolves.toBe(
      user.id,
    );
    expect((await rowFor(raw))?.usedAt).not.toBeNull();
  });

  it('refuses a second redemption', async () => {
    const raw = await service.issue(user.id, 'password_reset');
    await service.redeem(raw, 'password_reset');

    await expect(service.redeem(raw, 'password_reset')).rejects.toThrow(
      InvalidTokenException,
    );
  });

  it('refuses a token presented as the wrong type', async () => {
    const raw = await service.issue(user.id, 'password_reset');

    // A reset link must not double as a verification link, or the weaker flow
    // could be used to spend the stronger token.
    await expect(service.redeem(raw, 'email_verification')).rejects.toThrow(
      InvalidTokenException,
    );

    // …and it is still unspent afterwards.
    expect((await rowFor(raw))?.usedAt).toBeNull();
  });

  it('refuses an expired token', async () => {
    const raw = await service.issue(user.id, 'password_reset');

    await context.db
      .update(verificationTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(verificationTokens.tokenHash, sha256Hex(raw)));

    await expect(service.redeem(raw, 'password_reset')).rejects.toThrow(
      InvalidTokenException,
    );
  });

  it('refuses a token that was never issued', async () => {
    await expect(
      service.redeem('never-issued-token', 'email_verification'),
    ).rejects.toThrow(InvalidTokenException);
  });

  it('invalidates the outstanding token of the same type when a new one is issued', async () => {
    const first = await service.issue(user.id, 'email_verification');
    const second = await service.issue(user.id, 'email_verification');

    // Asking for a new link must not leave the old inbox holding a working one.
    await expect(service.redeem(first, 'email_verification')).rejects.toThrow(
      InvalidTokenException,
    );
    await expect(service.redeem(second, 'email_verification')).resolves.toBe(
      user.id,
    );
  });

  it('leaves the other type outstanding when one is reissued', async () => {
    const verification = await service.issue(user.id, 'email_verification');
    await service.issue(user.id, 'password_reset');
    await service.issue(user.id, 'password_reset');

    await expect(
      service.redeem(verification, 'email_verification'),
    ).resolves.toBe(user.id);
  });

  it('does not touch another user’s tokens', async () => {
    const other = await context.createUser();
    const otherToken = await service.issue(other.id, 'email_verification');

    await service.issue(user.id, 'email_verification');
    await service.issue(user.id, 'email_verification');

    const [row] = await context.db
      .select()
      .from(verificationTokens)
      .where(
        and(
          eq(verificationTokens.userId, other.id),
          eq(verificationTokens.tokenHash, sha256Hex(otherToken)),
        ),
      );

    expect(row?.usedAt).toBeNull();
  });
});
