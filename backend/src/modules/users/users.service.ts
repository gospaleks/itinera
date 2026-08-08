import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import {
  DRIZZLE,
  type DrizzleDatabase,
  type DrizzleExecutor,
} from '../../database';
import {
  TravelPreferencesSchema,
  emptyPreferences,
  parseStoredPreferences,
  type TravelPreferences,
  type UpdatePreferencesRequest,
} from './dto';
import {
  EmailAlreadyRegisteredException,
  UserNotFoundException,
} from './exceptions';
import { TravelProfilesRepository } from './travel-profiles.repository';
import {
  UsersRepository,
  type User,
  type UserCredentials,
} from './users.repository';

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  displayName: string;
}

export interface UpdateUserInput {
  displayName?: string;
  avatarUrl?: string | null;
}

/**
 * The only way into the `users` and `travel_profiles` tables from outside this
 * module (docs/01-architecture.md §3.2).
 */
@Injectable()
export class UsersService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDatabase,
    private readonly users: UsersRepository,
    private readonly travelProfiles: TravelProfilesRepository,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(UsersService.name);
  }

  /**
   * Creates the account and its empty travel profile in one transaction.
   *
   * Both rows or neither. `travel_profiles.user_id` is primary key and foreign
   * key at once, so a user without a profile is a state no later code is written
   * to handle: `updatePreferences` treats a missing profile as a missing user,
   * and the agent reads the document straight through `findPreferences`.
   *
   * @throws EmailAlreadyRegisteredException
   */
  async createWithProfile(input: CreateUserInput): Promise<User> {
    const user = await this.db.transaction(async (tx) => {
      const created = await this.users.create(input, tx);

      if (!created) {
        // Rolling back explicitly rather than letting the insert's own error
        // escape: the unique violation is a business outcome here, not a
        // database failure, and the caller gets a 409 rather than a 500.
        return null;
      }

      await this.travelProfiles.create(created.id, tx);
      return created;
    });

    if (!user) {
      throw new EmailAlreadyRegisteredException();
    }

    this.logger.info({ userId: user.id }, 'user.created');
    return user;
  }

  /** @throws UserNotFoundException */
  async getById(id: string): Promise<User> {
    const user = await this.users.findById(id);

    if (!user) {
      throw new UserNotFoundException();
    }

    return user;
  }

  /**
   * Finds an account by address, or answers `null`.
   *
   * The one read on this service that does **not** throw when nothing matches.
   * Its caller is `forgot-password`, where "no such account" is an ordinary
   * outcome that has to produce exactly the same 204 as a hit
   * (docs/04-api-contract.md §3.9) — turning it into an exception would put the
   * enumeration answer into the control flow of the only endpoint written to
   * withhold it.
   */
  findByEmail(email: string): Promise<User | null> {
    return this.users.findByEmail(email);
  }

  /**
   * The one sanctioned exit for `password_hash`
   * (docs/03-backend-conventions.md §5.6). The caller compares it and discards
   * it; nothing derived from it is ever returned.
   */
  findCredentials(email: string): Promise<UserCredentials | null> {
    return this.users.findCredentialsByEmail(email);
  }

  /** @throws UserNotFoundException */
  async updateProfile(id: string, patch: UpdateUserInput): Promise<User> {
    const user = await this.users.update(id, patch);

    if (!user) {
      throw new UserNotFoundException();
    }

    return user;
  }

  /**
   * Confirms the address.
   *
   * The trailing executor is not decoration: the caller is `AuthService`, which
   * redeems the verification token and writes this flag in one transaction, so
   * that a token can never be spent without the confirmation landing
   * (docs/03-backend-conventions.md §5.8). `AuthModule` still does not query
   * `users` — it opens the transaction and this module runs the statement.
   *
   * @throws UserNotFoundException
   */
  async markEmailVerified(
    id: string,
    executor?: DrizzleExecutor,
  ): Promise<User> {
    const user = await this.users.markEmailVerified(id, executor);

    if (!user) {
      throw new UserNotFoundException();
    }

    this.logger.info({ userId: user.id }, 'user.email_verified');
    return user;
  }

  /**
   * Stores an already-hashed password.
   *
   * The trailing executor carries the same weight as it does on
   * `markEmailVerified`, and more of it: `reset-password` spends a single-use
   * token, writes this hash, confirms the address and ends every session, and a
   * failure part-way through must not leave a spent token beside an unchanged
   * password (docs/03-backend-conventions.md §5.8).
   *
   * @throws UserNotFoundException
   */
  async setPassword(
    id: string,
    passwordHash: string,
    executor?: DrizzleExecutor,
  ): Promise<User> {
    const user = await this.users.updatePasswordHash(
      id,
      passwordHash,
      executor,
    );

    if (!user) {
      throw new UserNotFoundException();
    }

    this.logger.info({ userId: user.id }, 'user.password_changed');
    return user;
  }

  /**
   * The caller's travel profile.
   *
   * @throws UserNotFoundException
   */
  async getPreferences(id: string): Promise<TravelPreferences> {
    const stored = await this.travelProfiles.findPreferences(id);

    if (!stored) {
      throw new UserNotFoundException();
    }

    return parseStoredPreferences(stored);
  }

  /**
   * The same read, answering the empty document instead of throwing.
   *
   * The one preferences read that does **not** throw, for the same shape of
   * reason `findByEmail` does not: its caller is the agent, where a profile is
   * advisory context rather than the thing being asked for. An account deleted
   * inside an access token's window (ADR-0001) would otherwise turn a chat turn
   * into a 404 raised from inside the model pipeline, where the error envelope
   * cannot reach it — and "plan a trip without knowing they like museums" is a
   * better answer than a failed request.
   */
  async findPreferences(id: string): Promise<TravelPreferences> {
    const stored = await this.travelProfiles.findPreferences(id);

    return stored ? parseStoredPreferences(stored) : emptyPreferences();
  }

  /**
   * Merges a patch into the stored document and returns the result.
   *
   * The merge is a plain spread because the stored shape is dense: a key present
   * in the patch wins, a key absent from it keeps its stored answer, and `null`
   * for a scalar clears it without needing a rule of its own. The result is
   * validated before it is written, so a document that has been in the column
   * since an older schema version cannot survive a patch unmigrated.
   *
   * Inside a transaction with the row locked on the read: this is a
   * read-modify-write of a single `jsonb` document, and two patches landing
   * together would otherwise resolve as last-write-wins, dropping the earlier
   * one with nothing to show for it.
   *
   * @throws UserNotFoundException
   */
  async updatePreferences(
    id: string,
    patch: UpdatePreferencesRequest,
  ): Promise<TravelPreferences> {
    const updated = await this.db.transaction(async (tx) => {
      const stored = await this.travelProfiles.findPreferencesForUpdate(id, tx);

      if (!stored) {
        return null;
      }

      const merged = TravelPreferencesSchema.parse({
        ...parseStoredPreferences(stored),
        ...patch,
      });

      await this.travelProfiles.updatePreferences(id, merged, tx);
      return merged;
    });

    if (!updated) {
      throw new UserNotFoundException();
    }

    this.logger.info({ userId: id }, 'user.preferences_updated');
    return updated;
  }

  /** @throws UserNotFoundException */
  async markLoggedIn(id: string): Promise<User> {
    const user = await this.users.touchLastLogin(id);

    if (!user) {
      throw new UserNotFoundException();
    }

    return user;
  }
}
