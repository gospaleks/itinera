import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** Long enough for a sentence, short enough to render in a sidebar. */
export const THREAD_TITLE_MAX_LENGTH = 120;

/**
 * Creating a conversation up front, before anything has been said in it.
 *
 * `title` is optional and usually omitted: an untitled thread is what the agent
 * titles itself after the first turn, and supplying one here deliberately opts
 * out of that (generation only runs when the thread has no title). The whole
 * body may be absent, which is the common case.
 */
export const CreateThreadRequestSchema = z.object({
  title: z.string().trim().min(1).max(THREAD_TITLE_MAX_LENGTH).optional(),
});

export type CreateThreadRequest = z.infer<typeof CreateThreadRequestSchema>;

export class CreateThreadRequestDto extends createZodDto(
  CreateThreadRequestSchema,
) {}
