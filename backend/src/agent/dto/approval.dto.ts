import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * Answering an approval request.
 *
 * **What is not here is the point: there is no `runId`.** The client names the
 * conversation, and the server finds the suspended run itself through
 * `listSuspendedRuns({ threadId, resourceId })`, where `resourceId` came from
 * the verified JWT. So a caller cannot answer an approval belonging to somebody
 * else — not because a check rejects it, but because there is no field through
 * which another user's run could be named. It is the same move
 * `get_traveler_profile` makes with its empty input schema (hard rule 4): the
 * hole is unreachable rather than filtered.
 *
 * That the `runId` nevertheless *leaves* the server is fine and is worth stating,
 * because it looks like a contradiction. `toAISdkStream` puts it on the wire
 * twice — as `approvalId` (`<runId>::<toolCallId>`) on the `tool-approval-request`
 * part, and in full on the `data-tool-call-approval` part
 * (@mastra/ai-sdk/dist/index.js:9195-9211). It is an identifier for a run the
 * caller already owns; what makes forgery impossible is that nothing ever reads
 * it back.
 *
 * `strictObject`, so a body carrying `userId` is a 400 rather than a silently
 * ignored field.
 */
export const ChatApprovalRequestSchema = z.strictObject({
  threadId: z.uuid(),
  /** `true` approves the pending tool call, `false` declines it. */
  approved: z.boolean(),
  /**
   * Which pending call is being answered. Optional, and verified when sent.
   *
   * Mastra resumes the most recent suspended call when this is omitted, which is
   * right for the ordinary case of one pending approval. Sending it closes the
   * window in which a client shows one call to the user and a different one
   * executes — the argument-drift concern in Mastra's own approval docs. This
   * project needs no argument fingerprint on top of that, because the arguments
   * never round-trip through the client: they are read back out of the run's
   * snapshot by `GET /agent/threads/{id}/pending-approval`.
   */
  toolCallId: z.string().min(1).optional(),
});

export type ChatApprovalRequest = z.infer<typeof ChatApprovalRequestSchema>;

export class ChatApprovalRequestDto extends createZodDto(
  ChatApprovalRequestSchema,
) {}

/**
 * A tool call waiting for a human answer.
 *
 * `args` is what the *model* proposed and what will execute verbatim if this is
 * approved, read out of the run's stored snapshot rather than remembered by the
 * client. That is what lets a browser that was reloaded — or that reconnected to
 * a different server instance — re-render the confirmation dialog showing
 * exactly the change at stake.
 */
export const PendingApprovalSchema = z.object({
  toolCallId: z.string(),
  toolName: z.string(),
  args: z.record(z.string(), z.unknown()),
  suspendedAt: z.iso.datetime(),
});

export type PendingApproval = z.infer<typeof PendingApprovalSchema>;

/**
 * An envelope with a nullable member rather than a 200/204 split.
 *
 * "Is anything waiting?" is one question and deserves one response shape. It
 * also matches the dense-document convention the preferences schema established
 * (CLAUDE.md §4.5.28): absence is `null`, never an absent field and never a
 * different status code a client has to branch on before it can parse anything.
 */
export const PendingApprovalResponseSchema = z.object({
  pending: PendingApprovalSchema.nullable(),
});

export type PendingApprovalResponse = z.infer<
  typeof PendingApprovalResponseSchema
>;

export class PendingApprovalResponseDto extends createZodDto(
  PendingApprovalResponseSchema,
) {}
