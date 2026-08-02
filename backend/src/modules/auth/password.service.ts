import { Injectable, type OnModuleInit } from '@nestjs/common';
import * as argon2 from 'argon2';

import { loadConfiguration } from '../../config';

/**
 * The password that backs `dummyVerify`. Its value is irrelevant — nothing is
 * ever compared against it successfully — but it must be hashed with the same
 * parameters as a real password, which is why the hash is computed at startup
 * from configuration rather than pasted in as a constant.
 */
const DUMMY_PASSWORD = 'itinera-dummy-verification-password';

/**
 * Argon2id hashing, with the parameters fixed by configuration.
 *
 * Measured on the development machine (Node 24.18.1, argon2 0.45.1) at the
 * configured OWASP baseline of memoryCost 19456, timeCost 2, parallelism 1:
 * **median 57 ms per hash and 58 ms per verify** over twelve samples after a
 * warm-up.
 *
 * That is below the 250–500 ms band `docs/02-tech-stack.md` §3.5 suggests
 * aiming for, and the baseline is kept anyway: 19 MiB × 2 passes is the figure
 * OWASP publishes as sufficient, the floors in `env.schema.ts` are written
 * against it, and raising the cost would slow every login on a machine whose
 * speed says nothing about the eventual deployment target. The number is
 * recorded here so the trade-off is visible rather than assumed; the parameters
 * are configurable and floor-validated, so a deployment that wants more can
 * raise `ARGON2_MEMORY_COST` without touching this file.
 */
@Injectable()
export class PasswordService implements OnModuleInit {
  private readonly options: argon2.HashOptions;
  private dummyHash?: string;

  constructor() {
    const { argon2: params } = loadConfiguration();

    this.options = {
      type: argon2.argon2id,
      memoryCost: params.memoryCost,
      timeCost: params.timeCost,
      parallelism: params.parallelism,
    };
  }

  /**
   * Computes the dummy hash once, at startup.
   *
   * Lazily hashing on first use would make the very first login against an
   * unknown email the one request that pays for a hash *and* a verify — an
   * outlier in exactly the timing signal `dummyVerify` exists to flatten.
   */
  async onModuleInit(): Promise<void> {
    this.dummyHash = await argon2.hash(DUMMY_PASSWORD, this.options);
  }

  /** Hashes a plaintext password. The salt is generated per call by argon2. */
  async hash(plain: string): Promise<string> {
    return argon2.hash(plain, this.options);
  }

  /**
   * Checks a password against a stored hash.
   *
   * `hash` is nullable because `users.password_hash` is: the schema leaves room
   * for a future social login, and such an account has no password to check.
   * That path still burns a dummy verification before returning, so an account
   * that cannot be logged into with a password is indistinguishable, by timing,
   * from one where the password was simply wrong.
   *
   * Never throws. argon2 rejects a malformed or truncated hash by throwing, and
   * a corrupt row in the database is a `false`, not a 500.
   */
  async verify(hash: string | null, plain: string): Promise<boolean> {
    if (hash === null) {
      await this.dummyVerify();
      return false;
    }

    try {
      // argon2 reads the parameters out of the encoded hash, so a password
      // hashed under older settings still verifies after the configuration is
      // raised. Re-hashing on login is deliberately not implemented — there are
      // no legacy hashes yet, and the migration path belongs with the change
      // that first alters the parameters.
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }

  /**
   * Burns roughly one verification's worth of CPU and returns nothing.
   *
   * Login must take the same time whether or not the email exists. Without this,
   * an unknown email returns in microseconds while a known one spends ~57 ms in
   * argon2, and that difference is a working account-enumeration oracle
   * (docs/03-backend-conventions.md §5.5).
   */
  async dummyVerify(): Promise<void> {
    // Falls back to hashing if the lifecycle hook has not run — a unit test
    // constructing the service directly, for instance. Correctness of the
    // equalisation, not of the result, is what depends on the hook.
    const hash = (this.dummyHash ??= await argon2.hash(
      DUMMY_PASSWORD,
      this.options,
    ));

    await argon2.verify(hash, DUMMY_PASSWORD);
  }
}
