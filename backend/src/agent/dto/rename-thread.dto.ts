import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { THREAD_TITLE_MAX_LENGTH } from './create-thread.dto';

/**
 * Renaming is the one field this endpoint changes, so `title` is required
 * rather than optional — a `PATCH` with an empty body would otherwise be a
 * successful no-op, which reads as a bug at the call site.
 *
 * A renamed thread is never auto-titled afterwards: generation runs only on a
 * thread whose title is still empty, so the user's choice stands.
 */
export const RenameThreadRequestSchema = z.object({
  title: z.string().trim().min(1).max(THREAD_TITLE_MAX_LENGTH),
});

export type RenameThreadRequest = z.infer<typeof RenameThreadRequestSchema>;

export class RenameThreadRequestDto extends createZodDto(
  RenameThreadRequestSchema,
) {}
