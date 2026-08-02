import { PasswordService } from '../password.service';

describe('PasswordService', () => {
  let service: PasswordService;

  beforeAll(async () => {
    // No testing module: this service touches nothing but argon2 and the
    // configuration singleton, so constructing it directly is the whole setup.
    service = new PasswordService();
    await service.onModuleInit();
  });

  it('verifies a password against its own hash', async () => {
    const hash = await service.hash('correct horse battery staple');

    await expect(
      service.verify(hash, 'correct horse battery staple'),
    ).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await service.hash('correct horse battery staple');

    await expect(
      service.verify(hash, 'Correct horse battery staple'),
    ).resolves.toBe(false);
    await expect(service.verify(hash, '')).resolves.toBe(false);
  });

  it('produces a different hash each time, so equal passwords are not equal rows', async () => {
    const [first, second] = await Promise.all([
      service.hash('same password'),
      service.hash('same password'),
    ]);

    expect(first).not.toEqual(second);
  });

  it('encodes argon2id and the configured parameters into the hash', async () => {
    const hash = await service.hash('parameters are in the digest');

    // The encoded form is what lets a hash outlive a parameter change: argon2
    // reads its own cost back out on verify.
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).toContain('m=19456,p=1,t=2');
  });

  it('returns false instead of throwing on a malformed hash', async () => {
    await expect(service.verify('not-a-hash', 'anything')).resolves.toBe(false);
    await expect(service.verify('', 'anything')).resolves.toBe(false);
  });

  it('returns false for an account that has no password set', async () => {
    // `users.password_hash` is nullable for the deferred social login; such an
    // account must not be loggable into, and must not be identifiable as such.
    await expect(service.verify(null, 'anything')).resolves.toBe(false);
  });

  it('dummyVerify completes without throwing', async () => {
    await expect(service.dummyVerify()).resolves.toBeUndefined();
  });
});
