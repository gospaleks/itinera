import type { RequestUser } from './request-user';

declare global {
  namespace Express {
    /**
     * Passport writes whatever a strategy's `validate` returns onto `req.user`.
     * Every strategy in this application returns `RequestUser` and nothing else —
     * in particular never a raw token — so this augmentation is the type-level
     * statement of that invariant.
     *
     * `@types/passport` declares `Express.User` as an empty interface; this
     * widens that one declaration rather than competing with it.
     */
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- widening an existing declaration is the point
    interface User extends RequestUser {}
  }
}
