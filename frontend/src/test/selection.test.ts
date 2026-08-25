import { describe, expect, it } from "vitest"

import type {
  ItineraUIMessage,
  PendingSelection,
} from "@/features/chat/api/schemas"
import { withPendingSelection } from "@/features/chat/hooks/usePendingSelection"
import { activityPhase } from "@/features/chat/lib/activityPhase"
import { suspendedCalls } from "@/features/chat/lib/suspendedParts"
import {
  readSelectionAnswer,
  selectionRequestBody,
} from "@/features/chat/transport/chatTransport"
import selectionWire from "@/features/chat/transport/__fixtures__/selection-wire.json"

/**
 * Option selection, on the shapes the wire actually produces.
 *
 * **The fixture is the point.** Every part below comes from
 * `backend/test/selection-wire.e2e-spec.ts`, which drives the real tool through
 * the real `toAISdkStream`, so these assertions are made against bytes the
 * server sends rather than a shape this file invented. §4.8.46 is why: the
 * approval fixture was written by hand and had never worked, and nothing caught
 * it because nothing compared it to the wire.
 *
 * What is *not* covered here is the rendering. `SelectionCard` is a Base UI
 * radio group inside a chat bubble, and the parts of it worth checking —
 * keyboard traversal, the checked highlight, four cards at the smallest width —
 * are exactly the parts jsdom cannot see (§12.1). They are a person's, through
 * `?stream=selection`.
 */

/** The recorded suspend part, which is what everything here is built from. */
const suspendPart = (
  selectionWire.suspend as { type: string; data: unknown }[]
).find((part) => part.type === "data-tool-call-suspended")!

const suspendData = suspendPart.data as {
  toolCallId: string
  toolName: string
  suspendPayload: {
    options: { id: string; availability: string; note: string | null }[]
  }
}

function assistant(parts: ItineraUIMessage["parts"]): ItineraUIMessage {
  return { id: "m1", role: "assistant", parts }
}

/** The transcript exactly as a *history read* returns it: the call, no data part. */
function reloadedTranscript(): ItineraUIMessage[] {
  return [
    {
      id: "u1",
      role: "user",
      parts: [{ type: "text", text: "Gde da odsednem?" }],
    },
    assistant([
      {
        type: "tool-search_stays",
        toolCallId: suspendData.toolCallId,
        state: "input-available",
        input: { destination: "Lisbon" },
      },
    ]),
  ]
}

const pending: PendingSelection = {
  toolCallId: suspendData.toolCallId,
  toolName: suspendData.toolName,
  suspendPayload: suspendData.suspendPayload,
  suspendedAt: "2026-08-25T20:00:00.000Z",
}

describe("the recorded wire", () => {
  /**
   * A guard on the fixture itself. If the backend ever stopped emitting the
   * suspend part, every assertion below would still pass against a stale file —
   * so the file's own shape is checked before anything is concluded from it.
   */
  it("carries a suspend part with options and no finish", () => {
    const types = (selectionWire.suspend as { type: string }[]).map(
      (p) => p.type
    )

    expect(types).toContain("data-tool-call-suspended")
    expect(types).not.toContain("finish")
    expect(suspendData.suspendPayload.options.length).toBeGreaterThan(1)
  })

  it("has a flagged option, which is the card the agent has to explain", () => {
    const flagged = suspendData.suspendPayload.options.find(
      (option) => option.availability !== "available"
    )

    expect(flagged).toBeDefined()
    expect(flagged?.note).toBeTruthy()
  })
})

describe("suspendedCalls", () => {
  it("finds nothing in an ordinary message, and shares one empty map", () => {
    const a = suspendedCalls(assistant([{ type: "text", text: "hello" }]))
    const b = suspendedCalls(assistant([]))

    expect(a.size).toBe(0)
    // Identity, not just emptiness: the common path must not allocate.
    expect(a).toBe(b)
  })

  it("reports a suspended call as unanswered while it waits", () => {
    const calls = suspendedCalls(
      assistant([suspendPart as ItineraUIMessage["parts"][number]])
    )

    expect(calls.get(suspendData.toolCallId)).toEqual({ answered: false })
  })

  /**
   * The server decides what was chosen, not the client — an option can go while
   * the traveller decides, and the backend then confirms a different one or
   * none. Reading it off the tool output is what keeps the card honest.
   */
  it("reads the chosen option out of the tool's own output", () => {
    const calls = suspendedCalls(
      assistant([
        suspendPart as ItineraUIMessage["parts"][number],
        {
          type: "tool-search_stays",
          toolCallId: suspendData.toolCallId,
          state: "output-available",
          input: {},
          output: { ok: true, selected: { id: "stay_lisbon_07" } },
        },
      ])
    )

    expect(calls.get(suspendData.toolCallId)).toEqual({
      answered: true,
      chosenOptionId: "stay_lisbon_07",
    })
  })

  it("treats a failed call as answered, because there is nothing left to resume", () => {
    const calls = suspendedCalls(
      assistant([
        suspendPart as ItineraUIMessage["parts"][number],
        {
          type: "tool-search_stays",
          toolCallId: suspendData.toolCallId,
          state: "output-error",
          input: {},
          errorText: "the catalogue could not be reached",
        },
      ])
    )

    expect(calls.get(suspendData.toolCallId)?.answered).toBe(true)
  })
})

describe("activityPhase, with a suspended call", () => {
  /**
   * **The hang this stage exists to end.** Nothing marks the tool part, so
   * without the suspension lookup this reads `input-available` as `"gathering"`
   * and shimmers "Gathering data…" for as long as the traveller takes to
   * choose — under a card that is plainly waiting for them.
   *
   * The assertion is on **not `"gathering"`** rather than on `null`, and the
   * distinction is the point: a suspended call lands in the same fallthrough a
   * gated one does (`"thinking"`, pinned in `activityPhase.test.ts`), and this
   * matches that deliberately rather than changing settled behaviour. Neither is
   * ever shown, because `MessageList` only asks while a turn is streaming and a
   * turn waiting on a person is not — the indicator is gone either way.
   */
  it("does not claim to be gathering while the traveller is choosing", () => {
    const phase = activityPhase(
      assistant([
        {
          type: "tool-search_stays",
          toolCallId: suspendData.toolCallId,
          state: "input-available",
          input: {},
        },
        suspendPart as ItineraUIMessage["parts"][number],
      ])
    )

    expect(phase).not.toBe("gathering")
    // Same fallthrough as a pending approval, for the same reason.
    expect(phase).toBe("thinking")
  })

  /** The same call *before* it suspended is still an ordinary lookup. */
  it("still marks the search while it is searching", () => {
    expect(
      activityPhase(
        assistant([
          {
            type: "tool-search_stays",
            toolCallId: suspendData.toolCallId,
            state: "input-available",
            input: {},
          },
        ])
      )
    ).toBe("gathering")
  })
})

describe("withPendingSelection", () => {
  it("puts the options back into a reloaded transcript", () => {
    const patched = withPendingSelection(reloadedTranscript(), pending)
    const parts = patched[1].parts

    const restored = parts.find(
      (part) => part.type === "data-tool-call-suspended"
    )

    expect(restored).toBeDefined()
    // The same part shape the live stream produces, which is what keeps
    // `MessagePart` to one branch and the card to one input.
    expect((restored as { data: { toolCallId: string } }).data.toolCallId).toBe(
      suspendData.toolCallId
    )
  })

  it("returns the same array when there is nothing pending", () => {
    const messages = reloadedTranscript()

    expect(withPendingSelection(messages, null)).toBe(messages)
  })

  /**
   * Idempotent by identity, because `ChatSession` primes the cache with messages
   * that may already carry the part and the remount runs this over them again.
   */
  it("does not add the part twice", () => {
    const once = withPendingSelection(reloadedTranscript(), pending)

    expect(withPendingSelection(once, pending)).toBe(once)
  })

  it("carries it on a message of its own when there is no assistant turn", () => {
    const patched = withPendingSelection([], pending)

    expect(patched).toHaveLength(1)
    expect(patched[0].role).toBe("assistant")
  })
})

describe("the resume request body", () => {
  it("nests the answer the way the paused tool's own schema expects", () => {
    expect(
      selectionRequestBody({
        toolCallId: "call-1",
        selectedOptionId: "stay_lisbon_07",
      })
    ).toEqual({
      toolCallId: "call-1",
      resumeData: { selectedOptionId: "stay_lisbon_07" },
    })
  })

  it("round-trips through the reader the transports share", () => {
    const answer = { toolCallId: "call-1", selectedOptionId: "stay_lisbon_07" }

    expect(readSelectionAnswer(selectionRequestBody(answer))).toEqual(answer)
  })

  /**
   * The two continuations are told apart by which field is present, mirroring
   * how the *server* tells them apart — mutually exclusive fields on the
   * suspended run. So an approval body must not read as a selection, or a
   * decline would be posted to the resume route.
   */
  it("does not read an approval answer as a selection", () => {
    expect(
      readSelectionAnswer({ approved: true, toolCallId: "call-1" })
    ).toBeNull()
  })

  it("refuses a body with no option id", () => {
    expect(
      readSelectionAnswer({ toolCallId: "call-1", resumeData: {} })
    ).toBeNull()
    expect(readSelectionAnswer(undefined)).toBeNull()
  })
})
