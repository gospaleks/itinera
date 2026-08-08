import { toAISdkMessages } from '@mastra/ai-sdk/ui';
import type { MastraDBMessage } from '@mastra/core/memory';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** Mastra's own default is 40; 50 is a screenful and a bit for a chat client. */
export const THREAD_MESSAGES_DEFAULT_PER_PAGE = 50;
export const THREAD_MESSAGES_MAX_PER_PAGE = 100;

/**
 * The repository's first path-parameter schema.
 *
 * Validating the id as a UUID here is what turns a malformed one into 400
 * `VALIDATION_FAILED` instead of a database round trip ending in 404 — the same
 * distinction the chat body already draws for `threadId`.
 */
export const ThreadIdParamSchema = z.object({
  id: z.uuid(),
});

export type ThreadIdParam = z.infer<typeof ThreadIdParamSchema>;

export class ThreadIdParamDto extends createZodDto(ThreadIdParamSchema) {}

/**
 * The repository's first query schema.
 *
 * `z.coerce` rather than `z.number()`: query values arrive as strings, and a
 * plain numeric schema would reject every request that used the feature. The
 * upper bound on `perPage` is a limit on what one request can cost us, not a
 * guess at what a client wants.
 *
 * `page: 0` is the **newest** page — see `ThreadsService.history`.
 */
export const ThreadMessagesQuerySchema = z.object({
  page: z.coerce.number().int().min(0).default(0),
  perPage: z.coerce
    .number()
    .int()
    .min(1)
    .max(THREAD_MESSAGES_MAX_PER_PAGE)
    .default(THREAD_MESSAGES_DEFAULT_PER_PAGE),
});

export type ThreadMessagesQuery = z.infer<typeof ThreadMessagesQuerySchema>;

export class ThreadMessagesQueryDto extends createZodDto(
  ThreadMessagesQuerySchema,
) {}

/**
 * One message in AI SDK UI form.
 *
 * `parts` is deliberately the only permissive thing in this file. The part
 * union is the AI SDK's contract and it grows with every tool and data type the
 * agent gains — text today, tool calls and progress parts from stage 5. A closed
 * schema here would not reject those, it would silently *strip* them, and the
 * client would render a message with pieces missing and no error anywhere. What
 * is worth pinning is that each part announces its `type`; the rest travels.
 */
export const UiMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['system', 'user', 'assistant']),
  parts: z.array(z.looseObject({ type: z.string() })),
  metadata: z.unknown().optional(),
});

export const ThreadMessagesResponseSchema = z.object({
  messages: z.array(UiMessageSchema),
  total: z.number().int(),
  page: z.number().int(),
  perPage: z.number().int(),
  hasMore: z.boolean(),
});

export type ThreadMessagesResponse = z.infer<
  typeof ThreadMessagesResponseSchema
>;

export class ThreadMessagesResponseDto extends createZodDto(
  ThreadMessagesResponseSchema,
) {}

/** What `ThreadsService.history` returns: Mastra's page, already narrowed. */
export interface ThreadHistory {
  messages: MastraDBMessage[];
  total: number;
  page: number;
  perPage: number;
  hasMore: boolean;
}

/**
 * `version: 'v6'` for the same reason the stream passes it: stage 2 pinned the
 * chat response to the v6 UI message shape, and history that answered in v5
 * would hand a `useChat` client two different message types for one
 * conversation (docs/plans/02-agent-core.md, stage 3 departures).
 */
export function toThreadMessagesResponse(
  history: ThreadHistory,
): ThreadMessagesResponse {
  return {
    messages: toAISdkMessages(history.messages, { version: 'v6' }),
    total: history.total,
    page: history.page,
    perPage: history.perPage,
    hasMore: history.hasMore,
  };
}
