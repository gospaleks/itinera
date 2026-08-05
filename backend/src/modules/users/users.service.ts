import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import {
  DRIZZLE,
  type DrizzleDatabase,
  type DrizzleExecutor,
} from '../../database';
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
   * to handle — the agent in phase 2 reads the profile without checking that it
   * exists.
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

  /** @throws UserNotFoundException */
  async markLoggedIn(id: string): Promise<User> {
    const user = await this.users.touchLastLogin(id);

    if (!user) {
      throw new UserNotFoundException();
    }

    return user;
  }
}
