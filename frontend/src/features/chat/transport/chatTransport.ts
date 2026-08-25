import { DefaultChatTransport, isTextUIPart } from "ai"

import { apiRoutes } from "@/config/apiRoutes"
import { API_URL } from "@/config/env"
import { toPath } from "@/lib/apiPath"
import { getAccessToken } from "@/lib/authToken"
import type { ItineraUIMessage } from "@/features/chat/api/schemas"
import { createAuthThreadFetch } from "@/features/chat/transport/authThreadFetch"

/**
 * The transport `useChat` sends turns through.
 *
 * `DefaultChatTransport` rather than a hand-written `ChatTransport`, because the
 * only thing non-standard about this endpoint is *what* goes in the body and
 * *how* auth is resolved — both of which the transport exposes as seams
 * (`prepareSendMessagesRequest` and `fetch`). The stream format itself is the
 * AI SDK's own v6 UI message stream, written by the backend's `toAISdkStream`.
 */

/**
 * The AI SDK builds an absolute request URL from `api` alone — it has no
 * `baseURL` the way the axios instance does — so the prefix is prepended here.
 * `API_URL` is `/api/v1` in development, which the Vite proxy forwards; keeping
 * chat same-origin is what makes `X-Thread-Id` readable at all.
 */
function endpoint(key: Parameters<typeof toPath>[0]): string {
  return `${API_URL}${toPath(key)}`
}

export const CHAT_ENDPOINT = endpoint(apiRoutes.agent.chat())
export const CHAT_APPROVAL_ENDPOINT = endpoint(apiRoutes.agent.chatApproval())
export const CHAT_RESUME_ENDPOINT = endpoint(apiRoutes.agent.chatResume())

/** The text a user actually typed, gathered out of the message's parts. */
function lastUserText(messages: ItineraUIMessage[]): string {
  const message = messages.at(-1)
  if (!message) return ""

  // `isTextUIPart` is the SDK's own guard — narrower and more durable than a
  // hand-written `part.type === "text"` predicate, which would need updating if
  // the union ever gains a second text-shaped member.
  return message.parts
    .filter(isTextUIPart)
    .map((part) => part.text)
    .join("")
}

/** An answer to a gated tool call. */
export interface PendingAnswer {
  toolCallId: string
  approved: boolean
}

/**
 * The answer travels **with the request**, as `sendMessage`'s per-call `body`.
 *
 * The obvious alternative — a `getPendingAnswer()` getter beside `getThreadId`
 * — is wrong here, and quietly. `answer()` sets state and calls `sendMessage()`
 * in the same tick, so the transport the SDK reaches for is still the one built
 * by the *previous* render, whose closure sees the state as it was before the
 * click: no answer, and the turn goes to the chat endpoint with an empty
 * message. The thread id survives that pattern only because it is set by a
 * response rather than read in the same tick it is written.
 *
 * A per-request body has no such window: it is the argument of the call it
 * belongs to. `HttpChatTransport` merges it into what
 * `prepareSendMessagesRequest` receives (`ai/dist/index.mjs:13631`), and a
 * hand-written `ChatTransport` is handed it directly — which is what lets the
 * scripted transport recognise a continuation without a second mechanism.
 */
export function approvalRequestBody(
  answer: PendingAnswer
): Record<string, unknown> {
  return { approved: answer.approved, toolCallId: answer.toolCallId }
}

/**
 * The inverse, and the only thing that decides a request is a continuation.
 *
 * `object` rather than `Record<string, unknown>`, because that is how the two
 * transports are handed a request body — `ChatRequestOptions` types it as a bare
 * `object`, which has no index signature to read through.
 */
export function readApprovalAnswer(
  body: object | undefined
): PendingAnswer | null {
  if (!body) return null

  const { approved, toolCallId } = body as {
    approved?: unknown
    toolCallId?: unknown
  }

  if (typeof approved !== "boolean" || typeof toolCallId !== "string") {
    return null
  }

  return { approved, toolCallId }
}

/** A traveller's answer to a tool that paused to offer them options. */
export interface PendingSelectionAnswer {
  toolCallId: string
  selectedOptionId: string
}

/**
 * The selection's twin of {@link approvalRequestBody}, and it travels the same
 * way and for the same reason — see that function's note on why a per-request
 * body is the only non-stale channel.
 *
 * `resumeData` is nested rather than flattened because that is the shape the
 * *tool* defines: the server looks its `resumeSchema` up by the tool name from
 * the run's snapshot and validates this object against it. Flattening here would
 * mean the client deciding the shape of something the server owns.
 */
export function selectionRequestBody(
  answer: PendingSelectionAnswer
): Record<string, unknown> {
  return {
    toolCallId: answer.toolCallId,
    resumeData: { selectedOptionId: answer.selectedOptionId },
  }
}

/**
 * The inverse — what makes a request a *selection* continuation rather than an
 * approval one.
 *
 * The two are told apart by which field is present, never by a flag: an approval
 * body carries `approved`, a selection carries `resumeData`. That mirrors how
 * the *server* tells them apart — mutually exclusive fields on the suspended run
 * — so the client cannot invent a combination the backend has no route for.
 */
export function readSelectionAnswer(
  body: object | undefined
): PendingSelectionAnswer | null {
  if (!body) return null

  const { resumeData, toolCallId } = body as {
    resumeData?: unknown
    toolCallId?: unknown
  }

  if (typeof toolCallId !== "string" || typeof resumeData !== "object") {
    return null
  }

  const selectedOptionId = (resumeData as { selectedOptionId?: unknown })
    ?.selectedOptionId

  if (typeof selectedOptionId !== "string") return null

  return { toolCallId, selectedOptionId }
}

export interface ChatTransportOptions {
  /** See `authThreadFetch` — not called when the header is withheld. */
  onThreadId?: (threadId: string) => void
  /** Read at request time, not at construction: it changes as the turn resolves. */
  getThreadId: () => string | undefined
}

export function createChatTransport({
  onThreadId,
  getThreadId,
}: ChatTransportOptions): DefaultChatTransport<ItineraUIMessage> {
  return new DefaultChatTransport<ItineraUIMessage>({
    api: CHAT_ENDPOINT,
    credentials: "include",

    // A function, not an object. The transport is built once per conversation
    // and the access token is renewed underneath it; a captured header would go
    // stale after the first refresh and 401 every turn thereafter.
    headers: (): Record<string, string> => {
      const token = getAccessToken()
      return token ? { Authorization: `Bearer ${token}` } : {}
    },

    fetch: createAuthThreadFetch({ onThreadId }),

    /**
     * The backend's body is `{ message, threadId? }` — not the SDK's default
     * `{ id, messages, trigger, messageId }`.
     *
     * Only the latest user turn travels, because **the server owns history**:
     * it recalls the thread from `mastra_messages` itself. Sending the client's
     * copy would be both wasteful and a second source of truth, and the backend
     * would reject it anyway — `ChatRequestSchema` is a closed object.
     *
     * The `api` field of the return value overrides the URL per request
     * (`ai/dist/index.d.ts:3893-3914`), and that is how an approval is
     * answered: the same `useChat`, the same `fetch` with its refresh and its
     * `ApiError` conversion, a different endpoint. The alternative — a bespoke
     * fetch plus `readUIMessageStream` and `setMessages` — would have to
     * re-implement status, abort and the merge by hand.
     *
     * **The answer never carries a `runId`.** `POST /agent/chat/approval` takes
     * `{ threadId, approved, toolCallId? }` and finds the suspended run from the
     * JWT, which is what makes answering somebody else's approval unexpressible
     * rather than merely rejected (CLAUDE.md §4.6.35). The body is a
     * `strictObject`, so sending one would be a 400 rather than an ignored key.
     */
    prepareSendMessagesRequest: ({ messages, headers, credentials, body }) => {
      const threadId = getThreadId()

      // Checked before the approval answer, though the two are structurally
      // exclusive and the order therefore cannot matter today. Stated as an
      // order rather than left implicit because the *server* treats them as
      // exclusive too — answering one on the other's route is refused — so a
      // body that somehow carried both should resolve to exactly one endpoint
      // here rather than to whichever test happened to run first.
      const selection = readSelectionAnswer(body)

      if (selection) {
        return {
          headers,
          credentials,
          api: CHAT_RESUME_ENDPOINT,
          body: {
            threadId,
            toolCallId: selection.toolCallId,
            resumeData: { selectedOptionId: selection.selectedOptionId },
          },
        }
      }

      const answer = readApprovalAnswer(body)

      if (answer) {
        return {
          headers,
          credentials,
          api: CHAT_APPROVAL_ENDPOINT,
          body: {
            threadId,
            approved: answer.approved,
            // Sent rather than omitted. Omitting it answers "the most recently
            // suspended call", which is right almost always and wrong exactly
            // when it matters; naming the call means a stale card answers 404
            // instead of approving something the user never saw.
            toolCallId: answer.toolCallId,
          },
        }
      }

      const message = lastUserText(messages)

      if (message.length === 0) {
        // Unreachable through the composer, which will not send an empty
        // message. Reaching it means a turn was triggered with no user text and
        // no pending answer — a bug in this file's callers that would otherwise
        // surface as an opaque 400 from the server's own validation.
        throw new Error(
          "chatTransport: a turn was sent with no message, approval answer or selection"
        )
      }

      return {
        headers,
        credentials,
        body: {
          message,
          // Omitted rather than sent as null: `threadId` is
          // `z.uuid().optional()`, and omitting it is what asks the server to
          // start a conversation.
          ...(threadId ? { threadId } : {}),
        },
      }
    },
  })
}
