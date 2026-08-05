import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';

import {
  DRIZZLE,
  isUniqueViolation,
  schema,
  type DrizzleDatabase,
  type DrizzleExecutor,
} from '../../database';

const { users } = schema;

/**
 * The user shape every layer above this repository sees.
 *
 * `password_hash` is absent by construction rather than by remembering to omit
 * it — the type makes a leak a compile error rather than a review catch
 * (docs/03-backend-conventions.md §5.6).
 */
export interface User {
  id: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  avatarUrl: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

/**
 * The one shape that carries the hash. Never returned to a controller, never in
 * a DTO, never in a barrel outside this module. The caller compares it and
 * discards it.
 */
export interface UserCredentials {
  id: string;
  email: string;
  passwordHash: string | null;
}

/** Named once, so no query can widen itself into selecting the hash by accident. */
const USER_COLUMNS = {
  id: users.id,
  email: users.email,
  emailVerified: users.emailVerified,
  displayName: users.displayName,
  avatarUrl: users.avatarUrl,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
} as const;

/** The index that decides a duplicate registration. */
const EMAIL_UNIQUE_INDEX = 'users_email_uq';

/**
 * Owns the `users` table (docs/01-architecture.md §3.2).
 *
 * Every method takes an optional executor so a caller already inside a
 * transaction can enlist these writes in it; without one they run on the pool.
 */
@Injectable()
export class UsersRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDatabase) {}

  /**
   * Creates an account.
   *
   * Returns `null` when the email is taken. The unique index is the authority
   * rather than a preceding `SELECT`: two concurrent registrations of the same
   * address would both pass that check, and only one can pass the index.
   */
  async create(
    input: { email: string; passwordHash: string; displayName: string },
    executor: DrizzleExecutor = this.db,
  ): Promise<User | null> {
    try {
      const [row] = await executor
        .insert(users)
        .values({
          email: input.email,
          passwordHash: input.passwordHash,
          displayName: input.displayName,
        })
        .returning(USER_COLUMNS);

      if (!row) {
        throw new Error('user insert returned no row');
      }

      return row;
    } catch (error) {
      if (isUniqueViolation(error, EMAIL_UNIQUE_INDEX)) {
        return null;
      }

      throw error;
    }
  }

  async findById(
    id: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<User | null> {
    const [row] = await executor
      .select(USER_COLUMNS)
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    return row ?? null;
  }

  /**
   * Looks an account up by address, without its hash.
   *
   * Deliberately not `findCredentialsByEmail`: `forgot-password` needs a display
   * name and an address to write an email with, and nothing else. Routing it
   * through the credentials query would put `password_hash` in the hands of a
   * caller that has no comparison to make with it, for no gain
   * (docs/03-backend-conventions.md §5.6).
   *
   * Lower-cases the argument for the same reason `findCredentialsByEmail` does —
   * `CHECK (email = lower(email))` means a mixed-case address can never match.
   */
  async findByEmail(
    email: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<User | null> {
    const [row] = await executor
      .select(USER_COLUMNS)
      .from(users)
      .where(eq(users.email, email.trim().toLowerCase()))
      .limit(1);

    return row ?? null;
  }

  /**
   * Reads the stored hash for a login attempt.
   *
   * Lower-cases the argument itself. `CHECK (email = lower(email))` means a
   * mixed-case address can never match a stored one, so honouring the database
   * invariant belongs at the query — not only in the Zod schema, which a caller
   * that never passed through a controller would bypass.
   */
  async findCredentialsByEmail(
    email: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<UserCredentials | null> {
    const [row] = await executor
      .select({
        id: users.id,
        email: users.email,
        passwordHash: users.passwordHash,
      })
      .from(users)
      .where(eq(users.email, email.trim().toLowerCase()))
      .limit(1);

    return row ?? null;
  }

  /** Patches the profile fields a user may change. `null` when the id is unknown. */
  async update(
    id: string,
    patch: { displayName?: string; avatarUrl?: string | null },
    executor: DrizzleExecutor = this.db,
  ): Promise<User | null> {
    const [row] = await executor
      .update(users)
      .set(patch)
      .where(eq(users.id, id))
      .returning(USER_COLUMNS);

    return row ?? null;
  }

  /**
   * Marks the address confirmed.
   *
   * Unconditional rather than `WHERE email_verified = false`: the caller has
   * already spent a single-use token to get here, and answering "not found" to a
   * user who is simply verified twice would be a lie. Writing `true` over `true`
   * costs one row version and keeps the return shape honest.
   */
  async markEmailVerified(
    id: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<User | null> {
    const [row] = await executor
      .update(users)
      .set({ emailVerified: true })
      .where(eq(users.id, id))
      .returning(USER_COLUMNS);

    return row ?? null;
  }

  /**
   * Replaces the stored password hash.
   *
   * Takes the hash, never the plaintext: argon2 lives in `PasswordService` and
   * this layer must not become a second place that decides how a password is
   * stored. `USER_COLUMNS` in `returning` means the new hash does not come back
   * out — the caller wrote it and has no further use for it.
   */
  async updatePasswordHash(
    id: string,
    passwordHash: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<User | null> {
    const [row] = await executor
      .update(users)
      .set({ passwordHash })
      .where(eq(users.id, id))
      .returning(USER_COLUMNS);

    return row ?? null;
  }

  /**
   * Records a successful sign-in.
   *
   * One `UPDATE … RETURNING` rather than an update followed by a read, so the
   * login response reports the value that was just written without a second
   * round trip or a chance of reading a stale row.
   */
  async touchLastLogin(
    id: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<User | null> {
    const [row] = await executor
      .update(users)
      .set({ lastLoginAt: sql`now()` })
      .where(eq(users.id, id))
      .returning(USER_COLUMNS);

    return row ?? null;
  }
}
