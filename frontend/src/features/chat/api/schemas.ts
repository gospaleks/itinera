import type { UIMessage } from "ai"
import { z } from "zod"

/**
 * The chat and thread wire shapes.
 *
 * Two different registers live in this file, deliberately. The *envelopes* the
 * REST endpoints answer with are parsed strictly, the way every other feature
 * parses its responses (plan 04 D5). The *messages* inside them are not: see
 * `ThreadMessagesResponseSchema` for why a closed schema there would be a
 * data-loss bug rather than a safety measure.
 */

// ---------------------------------------------------------------------------
// Message types — the AI SDK side, which is types only and never parsed
// ---------------------------------------------------------------------------

/**
 * A progress event. Transient: it reaches the client and is deliberately never
 * persisted (CLAUDE.md §4.5.42), so a history read replays the conversation
 * without it.
 *
 * The AI SDK enforces that structurally — a chunk carrying `transient: true`
 * fires `onData` and then `break`s before the part is appended
 * (`ai/dist/index.mjs:6306-6308`). So this type is reachable **only** through
 * `onData`; looking for it in `message.parts` finds nothing, always.
 *
 * Mirrors `ToolProgress` in `backend/src/agent/tools/progress.ts`.
 */
export interface AgentStepData {
  /** The tool's id, so two concurrent calls can be told apart. */
  tool: string
  /** `done` and `failed` are both terminal. */
  status: "geocoding" | "fetching" | "done" | "failed"
  /** A short human-readable phrase, shown verbatim. */
  label: string
}

/**
 * A guardrail refusal. **Not** transient, which is the useful half of the
 * contract: `@mastra/ai-sdk` emits it as a plain data chunk
 * (`dist/index.js:9113`), so it lands in `message.parts` *and* fires `onData`,
 * and a decline can be styled declaratively from the message rather than from
 * side-channel state.
 *
 * It is still absent after a reload — a refused turn persists nothing — and
 * that is correct, not a bug.
 */
export interface TripwireData {
  reason?: string
  retry?: boolean
  metadata?: {
    category?: string
    language?: string
    refusal?: string
  }
  processorId?: string
}

/**
 * The richer half of the two-part approval event (CLAUDE.md §4.7.4). The other
 * half is the protocol-level `tool-approval-request` part, which carries only
 * `approvalId` and `toolCallId`; this one carries what the user is actually
 * being asked to approve.
 *
 * Stage 3 only has to not swallow it. Stage 4 renders it.
 */
export interface ToolCallApprovalData {
  runId: string
  toolCallId: string
  toolName: string
  args: Record<string, unknown>
  resumeSchema?: unknown
}

/**
 * The application's message type.
 *
 * Declaring the data parts is what types `onData`'s argument — including for
 * the transient one, which never appears in `parts` but is still narrowed by
 * this parameter.
 */
export type ItineraUIMessage = UIMessage<
  unknown,
  {
    "agent-step": AgentStepData
    tripwire: TripwireData
    "tool-call-approval": ToolCallApprovalData
  }
>

export type ItineraUIPart = ItineraUIMessage["parts"][number]

// ---------------------------------------------------------------------------
// Wire shapes
// ---------------------------------------------------------------------------

/**
 * A conversation as the sidebar sees it.
 *
 * `title` is nullable and the null is meaningful: Mastra stores an untitled
 * thread as `''` and the backend maps that to `null`
 * (`backend/src/agent/dto/thread.dto.ts:42-55`), which is what lets a client
 * tell "not named yet" from a name. It becomes non-null a second or two after
 * the first turn, when the auto-title lands — so the list is refetched then.
 */
export const ThreadSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export type Thread = z.infer<typeof ThreadSchema>

/** An envelope rather than a bare array, matching the backend's own reasoning. */
export const ThreadListResponseSchema = z.object({
  threads: z.array(ThreadSchema),
})

/**
 * One message of history.
 *
 * `parts` is `z.unknown()` on purpose, and it is the one place in this codebase
 * where that is the careful choice rather than the lazy one. The part union is
 * the AI SDK's contract and it grows with every tool and data type the agent
 * gains. A closed schema here would not *reject* an unknown part, it would
 * silently **strip** it, and the message would render with pieces missing and
 * nothing anywhere to say so. The backend's own DTO reaches the same conclusion
 * for the same reason (`thread-messages.dto.ts:51-60`).
 *
 * The parts are then narrowed where they are rendered, by `type`, with an
 * unknown type rendering nothing.
 */
export const ThreadMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["system", "user", "assistant"]),
  parts: z.array(z.unknown()),
  metadata: z.unknown().optional(),
})

/**
 * **Page 0 is the newest page**, and messages read oldest-first *within* a page
 * (CLAUDE.md §4.7.7). This is the only paginated endpoint in the API, and the
 * direction is not a choice the backend made — it falls out of Mastra's
 * `recall` — but it is also what a chat client wants.
 */
export const ThreadMessagesResponseSchema = z.object({
  messages: z.array(ThreadMessageSchema),
  total: z.number().int(),
  page: z.number().int(),
  perPage: z.number().int(),
  hasMore: z.boolean(),
})

export type ThreadMessagesResponse = z.infer<
  typeof ThreadMessagesResponseSchema
>

/**
 * `GET /agent/threads/{id}/pending-approval`, for a page reloaded mid-approval.
 *
 * `args` comes out of the run's stored snapshot rather than from the client, so
 * what the user confirms is what runs. Stage 4 consumes this; it is declared
 * here because it belongs to the same wire surface.
 */
export const PendingApprovalResponseSchema = z.object({
  pending: z
    .object({
      toolCallId: z.string(),
      toolName: z.string(),
      args: z.record(z.string(), z.unknown()),
      suspendedAt: z.iso.datetime(),
    })
    .nullable(),
})

// ---------------------------------------------------------------------------
// Form shapes
// ---------------------------------------------------------------------------

/** Mirrors `THREAD_TITLE_MAX_LENGTH` — long enough for a sentence, short enough for a sidebar row. */
export const RenameThreadFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Enter a name for this conversation.")
    .max(120, "Use at most 120 characters."),
})

export type RenameThreadFormInput = z.input<typeof RenameThreadFormSchema>
export type RenameThreadFormValues = z.output<typeof RenameThreadFormSchema>

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

/** The composer's bound, mirroring `ChatRequestSchema`'s `MESSAGE_MAX_LENGTH`. */
export const CHAT_MESSAGE_MAX_LENGTH = 4000

export const ChatMessageSchema = z
  .string()
  .trim()
  .min(1)
  .max(CHAT_MESSAGE_MAX_LENGTH)
