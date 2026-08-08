import type { StorageThreadType } from '@mastra/core/memory';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * A conversation, as the client sees it.
 *
 * `id` is validated as a UUID for the same reason `AgentStatusResponseSchema`
 * validates `resourceId`: Mastra generates thread ids, and the chat endpoint
 * already accepts them back through `z.uuid()`. Keeping both ends on one format
 * means a change in Mastra's id generation fails loudly here rather than
 * silently splitting the contract in two.
 */
export const ThreadResponseSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type ThreadResponse = z.infer<typeof ThreadResponseSchema>;

export class ThreadResponseDto extends createZodDto(ThreadResponseSchema) {}

/**
 * An object rather than a bare array.
 *
 * The list is unpaginated on purpose — a user's conversations do not grow the
 * way one conversation's messages do (docs/04-api-contract.md §6.3) — but an
 * envelope leaves room to say otherwise later without breaking every client.
 */
export const ThreadListResponseSchema = z.object({
  threads: z.array(ThreadResponseSchema),
});

export type ThreadListResponse = z.infer<typeof ThreadListResponseSchema>;

export class ThreadListResponseDto extends createZodDto(
  ThreadListResponseSchema,
) {}

/**
 * Mastra stores an untitled thread as `title: ''`, not as null — `createThread`
 * writes `title || ''`. Mapping the empty string to null is what lets a client
 * tell "not titled yet" from a title, and it is the same emptiness the runtime
 * tests when it decides whether to generate one.
 */
export function toThreadResponse(thread: StorageThreadType): ThreadResponse {
  return {
    id: thread.id,
    title: thread.title || null,
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
  };
}

export function toThreadListResponse(
  threads: StorageThreadType[],
): ThreadListResponse {
  return { threads: threads.map(toThreadResponse) };
}
