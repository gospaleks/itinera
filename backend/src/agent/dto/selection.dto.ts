import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * Answering a tool that paused to offer the traveller a choice.
 *
 * **There is no `runId`, exactly as there is none on the approval request, and
 * for the same reason.** The client names the conversation; the server finds the
 * suspended run itself through `listSuspendedRuns({ threadId, resourceId })`,
 * where the resource id came from the verified JWT. Answering somebody else's
 * selection is therefore not rejected — it is unexpressible, which is the
 * property hard rule 4 asks for and a filter could only approximate.
 *
 * That the run id nevertheless *leaves* the server is fine, and worth restating
 * because it reads like a contradiction: `toAISdkStream` puts it on the wire
 * inside the `data-tool-call-suspended` part. It identifies a run the caller
 * already owns, and nothing ever reads it back.
 *
 * `strictObject`, so a body carrying `userId` is a 400 rather than a silently
 * ignored field.
 */
export const ChatResumeRequestSchema = z.strictObject({
  threadId: z.uuid(),
  /**
   * Which paused call is being answered. Optional, and verified when sent.
   *
   * Mastra resumes the most recent suspended call when this is omitted, which is
   * right for the ordinary case of one pending choice. Sending it closes the
   * window in which a client shows one set of options to the traveller while a
   * different call consumes their answer.
   */
  toolCallId: z.string().min(1).optional(),
  /**
   * The traveller's answer, in the shape the paused tool's `resumeSchema`
   * defines — `{ selectedOptionId }` for `search_stays`.
   *
   * **Deliberately loose here and strict one layer in.** This schema cannot know
   * which tool is pending, so validating the shape at the DTO would mean either
   * a union that has to be edited for every new selection tool, or a check that
   * silently accepts the wrong tool's answer. `SelectionsService` looks the
   * contract up by the tool name *from the snapshot* — never from the client —
   * and validates against that, which is also where the option id is checked
   * against the options actually offered.
   */
  resumeData: z.record(z.string(), z.unknown()),
});

export type ChatResumeRequest = z.infer<typeof ChatResumeRequestSchema>;

export class ChatResumeRequestDto extends createZodDto(
  ChatResumeRequestSchema,
) {}

/**
 * A tool call waiting for the traveller to choose.
 *
 * `suspendPayload` is what the *tool* wrote — the options, the query they
 * answer, and the sentence to render above them — read out of the run's stored
 * snapshot rather than remembered by the client.
 *
 * **This route is not a convenience, it is the only way a reloaded page can show
 * the cards again.** A suspend emits one `data-tool-call-suspended` part and
 * never mutates the tool part, and no `data-*` part survives a history read — so
 * after a refresh the transcript holds a tool call frozen at `input-available`
 * with nothing to say what it was waiting for. Live the client renders from the
 * data part; reloaded, from here. There is no third source (plan 05 §4.10.2).
 *
 * Typed as `unknown` rather than as the stay payload: the shape belongs to
 * whichever tool suspended, and this envelope should not have to change when a
 * second one does. The client discriminates on the payload's own `kind`.
 */
export const PendingSelectionSchema = z.object({
  toolCallId: z.string(),
  toolName: z.string(),
  suspendPayload: z.unknown(),
  suspendedAt: z.iso.datetime(),
});

export type PendingSelection = z.infer<typeof PendingSelectionSchema>;

/**
 * An envelope with a nullable member rather than a 200/404 split.
 *
 * Plan 05 stage 3 specified 404 for "nothing is waiting"; this follows
 * `PendingApprovalResponseSchema` instead, on its own argument: "is anything
 * waiting?" is one question and deserves one response shape, matching the dense
 * document convention (CLAUDE.md §4.5.28). Two neighbouring routes with two
 * contracts is a difference a client has to learn for nothing — and the client
 * that would pay for it is this project's own frontend, in stage 5.
 */
export const PendingSelectionResponseSchema = z.object({
  pending: PendingSelectionSchema.nullable(),
});

export type PendingSelectionResponse = z.infer<
  typeof PendingSelectionResponseSchema
>;

export class PendingSelectionResponseDto extends createZodDto(
  PendingSelectionResponseSchema,
) {}
