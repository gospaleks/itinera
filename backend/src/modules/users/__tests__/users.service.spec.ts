import { eq } from 'drizzle-orm';

import { schema } from '../../../database';
import {
  EmailAlreadyRegisteredException,
  UserNotFoundException,
} from '../exceptions';
import { UsersService } from '../users.service';
import { createUsersTestContext, type UsersTestContext } from './test-helpers';

const { travelProfiles, users } = schema;

describe('UsersService', () => {
  let context: UsersTestContext;
  let service: UsersService;

  const profileFor = async (userId: string) => {
    const [row] = await context.db
      .select()
      .from(travelProfiles)
      .where(eq(travelProfiles.userId, userId))
      .limit(1);

    return row ?? null;
  };

  const create = async (overrides: { email?: string } = {}) => {
    const user = await service.createWithProfile({
      email: overrides.email ?? context.uniqueEmail(),
      passwordHash: '$argon2id$not-a-real-hash',
      displayName: 'Users Spec User',
    });

    context.track(user.id);
    return user;
  };

  beforeAll(async () => {
    context = await createUsersTestContext();
    service = context.module.get(UsersService);
  });

  afterAll(async () => {
    await context.close();
  });

  describe('createWithProfile', () => {
    it('creates the user and the empty travel profile together', async () => {
      const user = await create();

      const profile = await profileFor(user.id);
      expect(profile).not.toBeNull();
      // The agent in phase 2 reads preferences without checking they exist.
      expect(profile?.preferences).toEqual({});
      expect(profile?.homeCity).toBeNull();
    });

    it('never returns the password hash', async () => {
      const user = await create();

      expect(user).not.toHaveProperty('passwordHash');
      expect(user).not.toHaveProperty('password_hash');
      expect(JSON.stringify(user)).not.toContain('argon2id');
    });

    it('rejects a duplicate email and leaves no orphan profile behind', async () => {
      const first = await create();

      // The rollback is the point: a travel_profiles row for a user that was
      // never committed would be impossible to reach and impossible to delete.
      const before = await context.db.select().from(travelProfiles);

      await expect(create({ email: first.email })).rejects.toThrow(
        EmailAlreadyRegisteredException,
      );

      const after = await context.db.select().from(travelProfiles);
      expect(after).toHaveLength(before.length);
    });

    it('rejects an email the CHECK constraint would refuse', async () => {
      // Normalisation happens in the Zod schema at the boundary, but the
      // constraint is what makes the property true for every caller — including
      // a seed script or an agent tool that never passes through a controller.
      await expect(
        create({ email: `Mixed-${context.uniqueEmail()}` }),
      ).rejects.toThrow();
    });
  });

  describe('findCredentials', () => {
    it('returns the stored hash for a login attempt', async () => {
      const user = await create();

      const credentials = await service.findCredentials(user.email);

      expect(credentials?.id).toBe(user.id);
      expect(credentials?.passwordHash).toBe('$argon2id$not-a-real-hash');
    });

    it('matches a mixed-case address, which the database could never store', async () => {
      const user = await create();

      const credentials = await service.findCredentials(
        `  ${user.email.toUpperCase()}  `,
      );

      expect(credentials?.id).toBe(user.id);
    });

    it('returns null for an unknown address rather than throwing', async () => {
      await expect(
        service.findCredentials('nobody@example.test'),
      ).resolves.toBeNull();
    });
  });

  describe('markLoggedIn', () => {
    it('writes lastLoginAt and returns the fresh row', async () => {
      const user = await create();
      expect(user.lastLoginAt).toBeNull();

      const updated = await service.markLoggedIn(user.id);

      // Returned by the same UPDATE that wrote it, so there is no window in
      // which the login response could report a stale value.
      expect(updated.lastLoginAt).not.toBeNull();
    });
  });

  describe('updateProfile', () => {
    it('patches only the fields supplied', async () => {
      const user = await create();
      await service.updateProfile(user.id, {
        avatarUrl: 'https://a.test/x.png',
      });

      const renamed = await service.updateProfile(user.id, {
        displayName: 'Renamed',
      });

      expect(renamed.displayName).toBe('Renamed');
      expect(renamed.avatarUrl).toBe('https://a.test/x.png');
      expect(renamed.email).toBe(user.email);
    });

    it('clears the avatar when null is supplied explicitly', async () => {
      const user = await create();
      await service.updateProfile(user.id, {
        avatarUrl: 'https://a.test/x.png',
      });

      const cleared = await service.updateProfile(user.id, { avatarUrl: null });

      expect(cleared.avatarUrl).toBeNull();
    });
  });

  describe('getById', () => {
    it('throws for a subject whose row is gone', async () => {
      const user = await create();
      await context.db.delete(users).where(eq(users.id, user.id));

      // Reachable on an authenticated route: an access token is stateless and
      // outlives the row it names (docs/adr/0001).
      await expect(service.getById(user.id)).rejects.toThrow(
        UserNotFoundException,
      );
    });
  });
});
