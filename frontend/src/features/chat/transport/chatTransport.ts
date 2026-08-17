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
     * The `api` field of the return value can override the URL per request, and
     * that is the seam stage 4's approval continuation uses to redirect a turn
     * to `POST /agent/chat/approval` (`ai/dist/index.d.ts:3893-3914`,
     * `dist/index.mjs:13642`). Stage 3 always returns the chat endpoint.
     */
    prepareSendMessagesRequest: ({ messages, headers, credentials }) => {
      const threadId = getThreadId()

      return {
        headers,
        credentials,
        body: {
          message: lastUserText(messages),
          // Omitted rather than sent as null: `threadId` is
          // `z.uuid().optional()`, and omitting it is what asks the server to
          // start a conversation.
          ...(threadId ? { threadId } : {}),
        },
      }
    },
  })
}
