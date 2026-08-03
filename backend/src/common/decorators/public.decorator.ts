import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Opts a route out of authentication.
 *
 * `JwtAuthGuard` is registered globally in `AppModule`, so the API denies by
 * default and a route must ask to be public. The reverse — remembering to
 * protect each new route — is the mistake that produces accidentally open
 * endpoints (docs/03-backend-conventions.md §5).
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
