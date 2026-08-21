import { isTextUIPart } from "ai"

import type { ItineraUIMessage } from "@/features/chat/api/schemas"

/**
 * What "copy this message" should put on the clipboard.
 *
 * The **text** parts and nothing else, which is a decision rather than a
 * convenience. A turn's message can also carry reasoning, tool calls with their
 * arguments and results, a refusal marker and an approval — and none of those is
 * what someone reaching for the copy button wants in a note or a chat with a
 * travelling companion. Reasoning is a trace, tool JSON is evidence; both are
 * deliberately *inspectable* on screen (`ReasoningBlock`, `ToolCard`) and
 * neither is the answer.
 *
 * Markdown source, not rendered text: the itinerary is headings, tables and
 * lists, and every plausible destination for it — a note, an editor, another
 * chat — renders markdown or shows it plainly. Reading `innerText` off the DOM
 * would flatten the table that carries the plan.
 *
 * Joined on a blank line, because a multi-step turn produces one text part per
 * step and each renders as its own block. Joining on nothing would run the last
 * sentence before a tool call into the first sentence after it.
 */
export function messageText(message: ItineraUIMessage): string {
  return message.parts
    .filter(isTextUIPart)
    .map((part) => part.text)
    .filter((text) => text.length > 0)
    .join("\n\n")
}
