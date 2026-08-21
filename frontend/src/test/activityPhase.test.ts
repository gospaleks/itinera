import { describe, expect, it } from "vitest"

import type { ItineraUIMessage } from "@/features/chat/api/schemas"
import { activityPhase } from "@/features/chat/lib/activityPhase"

/**
 * The phase derivation, on message shapes copied from what the wire actually
 * produces.
 *
 * Worth a spec where the rest of the chat is not (§12.1): this is a pure
 * function over the AI SDK's part union, so it needs no DOM, no transport and no
 * model — and the defect it replaced was **silent**. The old condition asked
 * whether the assistant had produced anything, which is true for the whole turn
 * after the first token, so every later silence went unmarked while `tsc`,
 * ESLint and the build stayed green. That is precisely the class of defect a run
 * can catch and a person reading the diff cannot.
 *
 * What is *not* covered here is anything about time: the appear delay and the
 * "Still …" wording live in `ActivityIndicator`'s two timers, and asserting them
 * would mean faking clocks around a component the suite otherwise never mounts.
 * They are exercised by hand through `?stream=multi-step`.
 */
function assistant(parts: ItineraUIMessage["parts"]): ItineraUIMessage {
  return { id: "m1", role: "assistant", parts }
}

describe("activityPhase", () => {
  it("waits when there is no message at all", () => {
    expect(activityPhase(undefined)).toBe("thinking")
  })

  it("waits when the last message is still the user's", () => {
    // The gap this covers is the longest one in a turn — the scope classifier
    // runs before the chat model is even asked — and a test that only looked
    // for "renderable content" would answer that the user's own message is
    // content and stay silent through it.
    const message: ItineraUIMessage = {
      id: "u1",
      role: "user",
      parts: [{ type: "text", text: "three days in Ohrid" }],
    }

    expect(activityPhase(message)).toBe("thinking")
  })

  it("waits through an opened but empty assistant message", () => {
    // `start` and `step-start` render nothing, and `text-start` creates the part
    // before the first delta arrives. All three are blank column.
    expect(
      activityPhase(
        assistant([
          { type: "step-start" },
          { type: "text", text: "", state: "streaming" },
        ])
      )
    ).toBe("thinking")
  })

  it("says nothing while text is streaming", () => {
    expect(
      activityPhase(
        assistant([{ type: "text", text: "Day 1", state: "streaming" }])
      )
    ).toBeNull()
  })

  it("says nothing while reasoning is streaming, even with no text yet", () => {
    expect(
      activityPhase(
        assistant([{ type: "reasoning", text: "", state: "streaming" }])
      )
    ).toBeNull()
  })

  it("comes back after a finished sentence, while the model composes a call", () => {
    // The regression that started all of this: text has arrived, the turn is
    // still live, and the model is producing no chunks at all.
    expect(
      activityPhase(
        assistant([{ type: "text", text: "Let me check.", state: "done" }])
      )
    ).toBe("thinking")
  })

  it("gathers while a tool call is awaiting its result", () => {
    expect(
      activityPhase(
        assistant([
          { type: "text", text: "Let me check.", state: "done" },
          {
            type: "tool-list_past_trips",
            toolCallId: "call-9",
            state: "input-available",
            input: {},
          },
        ])
      )
    ).toBe("gathering")
  })

  it("analyses once the result is back and the model resumes", () => {
    expect(
      activityPhase(
        assistant([
          {
            type: "tool-list_past_trips",
            toolCallId: "call-9",
            state: "output-available",
            input: {},
            output: { ok: true, trips: [] },
          },
        ])
      )
    ).toBe("analysing")
  })

  it("prefers the call in flight over one that has already landed", () => {
    expect(
      activityPhase(
        assistant([
          {
            type: "tool-get_weather_forecast",
            toolCallId: "call-1",
            state: "output-available",
            input: { location: "Ohrid" },
            output: { ok: true },
          },
          {
            type: "tool-convert_currency",
            toolCallId: "call-2",
            state: "input-streaming",
            input: undefined,
          },
        ])
      )
    ).toBe("gathering")
  })

  it("leaves a gated call awaiting an answer to its own card", () => {
    // `approval-requested`, which is the state a suspended call is really in —
    // `input-available` carries `approval?: never` in the SDK's union
    // (`ai/dist/index.d.ts:1743-1760`), so the shape this test first used could
    // not occur.
    //
    // The guard is load-bearing rather than tidy: without it this state falls
    // into the "has returned" branch and the continuation of an answered
    // approval would report "Analysing the results…" over a call that has run
    // nothing. The card is already speaking — its own busy state sits on the
    // button that answered it.
    expect(
      activityPhase(
        assistant([
          {
            type: "tool-save_trip",
            toolCallId: "call-3",
            state: "approval-requested",
            input: { title: "Ohrid" },
            approval: { id: "run-abc::call-3" },
          },
        ])
      )
    ).toBe("thinking")
  })

  it("leaves a declined call to its own card too", () => {
    expect(
      activityPhase(
        assistant([
          {
            type: "tool-save_trip",
            toolCallId: "call-3",
            state: "output-denied",
            input: { title: "Ohrid" },
            approval: { id: "run-abc::call-3", approved: false },
          },
        ])
      )
    ).toBe("thinking")
  })
})
