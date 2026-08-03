import { z } from 'zod';

/**
 * A normalised email address: trimmed and lower-cased before it is validated.
 *
 * Order matters. Zod 4 runs a format check before transforms appended after it,
 * so `z.email().trim()` *rejects* `"  a@b.com  "` instead of trimming it.
 * Normalising first and piping into the format check is the shape that works,
 * and `.meta()` restores `format: email` in the OpenAPI document, which the pipe
 * would otherwise drop.
 *
 * Normalising here rather than in a service means every caller past the boundary
 * can assume `users_email_lowercase` will accept what it holds
 * (docs/03-backend-conventions.md §3).
 */
export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email())
  .meta({ type: 'string', format: 'email' });
