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
 * `approvalId` and `toolCallId`.
 *
 * **Nothing renders this, and that is stage 4's finding rather than an
 * omission.** It is declared because it is the live wire shape and swallowing an
 * undeclared data part silently is worse than declaring one; but everything it
 * carries is already on the *tool* part, which exists first and survives a
 * reload. Mastra emits `tool-call` → `tool-input-available` before
 * `tool-call-approval` (`@mastra/ai-sdk/dist/index.js:9298`, `:9195`), so the
 * tool part's `input` **is** these `args` and its type suffix is this
 * `toolName`. Driving the card off one part rather than correlating two is what
 * makes the live and reloaded paths the same path — see `withPendingApproval`.
 *
 * The one thing that would break that equivalence is a backend
 * `toolPayloadTransform`, which rewrites `args` here and leaves `input` alone.
 * None is configured.
 *
 * `runId` stays required: on the wire it is always present
 * (`@mastra/ai-sdk/dist/index.js:9203`). It is deliberately *not* used —
 * `POST /agent/chat/approval` takes `toolCallId` and finds the run from the JWT,
 * which is what makes approving somebody else's write unexpressible
 * (CLAUDE.md §4.6.35).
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
/**
 * The provider ended the turn before the model had finished.
 *
 * Injected by `withCutShortNotice` at the backend's HTTP edge when a step
 * finishes for a reason that is neither terminal nor a continuation — `other`,
 * in practice, which is what the AI SDK maps every unrecognised provider reason
 * to (CLAUDE.md §4.8.101). `reason` is that mapped value, not the provider's
 * raw one, which survives only in the backend log.
 *
 * **It does not survive a reload**, unlike the truncated text beside it. The
 * chunk is written downstream of everything Mastra persists, exactly like the
 * fixed refusal — so a reloaded conversation shows the answer stopping with no
 * explanation. A known limit rather than a defect; making it durable means
 * writing into the message list from inside the agent run.
 */
export interface TurnCutShortData {
  reason: string
}

/**
 * A tool paused to let the traveller choose between options.
 *
 * **The asymmetry with an approval is the whole of what this type encodes.** An
 * approval emits *two* parts and mutates the tool part to `approval-requested`;
 * a suspend emits exactly **one** and never touches the tool part at all —
 * `convertMastraChunkToAISDKv6` special-cases `tool-call-approval` and lets
 * `tool-call-suspended` fall through to its single-part switch. `ai@6`'s tool
 * part `state` union has no `suspended` member, so this is structural rather
 * than an omission (plan 05 §4.10.2).
 *
 * That is why the card is driven from **this part** and not from the tool part,
 * the exact reverse of `ApprovalCard`. It also means the tool call itself is
 * left looking like one still running, which `suspendedParts.ts` is what
 * corrects.
 *
 * `runId` is on the wire and **deliberately unread**, exactly as on
 * {@link ToolCallApprovalData}: `POST /agent/chat/resume` sends `toolCallId` and
 * the server finds the run from the JWT, which is what makes answering somebody
 * else's selection unexpressible rather than merely rejected.
 *
 * `suspendPayload` is typed `unknown` and parsed, because the same document also
 * arrives from `GET …/pending-selection` — an HTTP response, where nothing but a
 * schema stands between the wire and the render.
 */
export interface ToolCallSuspendedData {
  state?: string
  runId: string
  toolCallId: string
  toolName: string
  suspendPayload: unknown
  resumeSchema?: unknown
}

export type ItineraUIMessage = UIMessage<
  unknown,
  {
    "agent-step": AgentStepData
    tripwire: TripwireData
    "tool-call-approval": ToolCallApprovalData
    "tool-call-suspended": ToolCallSuspendedData
    "turn-cut-short": TurnCutShortData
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
 * what the user confirms is what runs.
 *
 * The route answers **200 either way** — `{ pending: null }` when nothing is
 * waiting — so an absent approval is data, not an error, and needs no `catch`.
 * There is deliberately no `runId` in the response; see `ToolCallApprovalData`.
 */
export const PendingApprovalSchema = z.object({
  toolCallId: z.string(),
  toolName: z.string(),
  args: z.record(z.string(), z.unknown()),
  suspendedAt: z.iso.datetime(),
})

export type PendingApproval = z.infer<typeof PendingApprovalSchema>

export const PendingApprovalResponseSchema = z.object({
  pending: PendingApprovalSchema.nullable(),
})

/**
 * One stay, exactly as a card renders it.
 *
 * The backend's `StayOptionCardSchema`, restated rather than shared — the two
 * projects have no code in common and the wire is the contract (§4.9.1). Kept
 * **permissive where it can be**: `availability` is a plain string rather than
 * an enum, so a catalogue that grows a fifth reason does not blank the card. The
 * card shows what it is given.
 */
export const StayOptionCardSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.string(),
  neighbourhood: z.string(),
  pricePerNight: z.number(),
  total: z.number(),
  currency: z.string(),
  rating: z.number(),
  highlights: z.array(z.string()),
  lat: z.number(),
  lon: z.number(),
  availability: z.string(),
  /** One sentence saying what is wrong with this option, or `null`. */
  note: z.string().nullable(),
})

export type StayOptionCard = z.infer<typeof StayOptionCardSchema>

/**
 * What a suspended stay search is offering.
 *
 * `kind` discriminates because a later tool may suspend the same way, and a
 * client switching on the payload should not have to infer which it got from
 * which fields are present.
 */
export const StaySelectionPayloadSchema = z.object({
  kind: z.literal("stay"),
  options: z.array(StayOptionCardSchema),
  query: z.object({
    destination: z.string(),
    checkIn: z.string(),
    nights: z.number(),
    guests: z.number(),
  }),
  prompt: z.string(),
})

export type StaySelectionPayload = z.infer<typeof StaySelectionPayloadSchema>

/**
 * `GET /agent/threads/{id}/pending-selection`.
 *
 * 200 either way, `pending: null` when nothing waits — the same shape as the
 * approval route, so an unanswered conversation and an ordinary one are told
 * apart by data rather than by an error path.
 */
export const PendingSelectionSchema = z.object({
  toolCallId: z.string(),
  toolName: z.string(),
  suspendPayload: z.unknown(),
  suspendedAt: z.iso.datetime(),
})

export type PendingSelection = z.infer<typeof PendingSelectionSchema>

export const PendingSelectionResponseSchema = z.object({
  pending: PendingSelectionSchema.nullable(),
})

/**
 * `GET /agent/status`, and the only part of it anything reads.
 *
 * ## What `capabilities` is for
 *
 * The backend can be deployed with the travel-supply feature off
 * (`SUPPLY_PROVIDER=off`) or with no Mapbox token, and in both cases the tools
 * are **absent** rather than stubbed — the agent then truthfully says it cannot
 * search stays, because it has no tool to do it with. A client that rendered a
 * bookings screen against such a deployment would be offering a door to a room
 * that is not there.
 *
 * ## Read it once
 *
 * It comes from configuration on the server, so it cannot change while the
 * process is running. `staleTime: Infinity` in the hook, and no invalidation
 * anywhere: a capability that flipped mid-session would mean the API restarted
 * under the tab, and a reload is the honest response to that.
 *
 * Both booleans are **required**, deliberately. A client that could not tell
 * "off" from "an older server that does not say" would have to guess, and both
 * guesses are wrong somewhere.
 */
export const AgentCapabilitiesSchema = z.object({
  maps: z.boolean(),
  supply: z.boolean(),
})

export const AgentStatusSchema = z.object({
  resourceId: z.uuid(),
  agents: z.array(z.string()),
  capabilities: AgentCapabilitiesSchema,
})

export type AgentCapabilities = z.infer<typeof AgentCapabilitiesSchema>
export type AgentStatus = z.infer<typeof AgentStatusSchema>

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
