/**
 * Today's date, told to the model on every turn.
 *
 * ## Why this file exists
 *
 * A language model does not know what day it is. Asked to search for stays "in
 * June" it answers with the June nearest the data it was trained on, which is
 * in the past — and `SimulatedSupplySource.searchStays` refuses a check-in
 * before `context.now` and answers `[]`, so **every** stay search failed with
 * "No places were found for those dates" whatever the traveller asked for.
 *
 * Diagnosed from `mastra_ai_spans` on 2026-09-07 rather than inferred: six
 * consecutive `search_stays` calls across three cities, each carrying
 * `checkIn: "2025-06-10"` or `"2025-06-15"`, each answering with zero options.
 * Nothing failed and nothing logged — the tool's empty answer is a legitimate
 * one, so the agent dutifully told the traveller their dates were unavailable.
 *
 * The failure is not specific to supply. Every date the agent reasons about is
 * affected: "next weekend", the length of a plan, whether a forecast is inside
 * `get_weather_forecast`'s 16-day horizon. Supply is simply where it became
 * visible, because supply is the one tool that *rejects* a past date instead of
 * answering for it.
 *
 * ## Why it is a whole date and nothing finer
 *
 * The block is rendered to `YYYY-MM-DD` and a weekday, never to a time. Two
 * reasons, and the second is mechanical. A model does not need the hour to plan
 * a trip, and the hour would put a volatile string into the system prompt, which
 * is the one part of the request most worth keeping stable across turns. And
 * `travel.agent.spec.ts` asserts the prompt is byte-identical between two
 * renderings — with a timestamp in it that comparison would fail whenever the
 * two calls straddled a second.
 *
 * `now` is a parameter rather than a `new Date()` inside the renderer, matching
 * `SupplyContext.now` and for the same reason: a spec that cannot fix the clock
 * cannot assert what the prompt said.
 */

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/**
 * The date block, in UTC.
 *
 * UTC rather than the server's zone because every other date in this system is
 * UTC — `simulation/calendar.ts` quantises to UTC midnights, and dates cross the
 * supply boundary as bare `YYYY-MM-DD` strings. A prompt in local time and a
 * catalogue in UTC would disagree by a day for part of every day, which is the
 * kind of off-by-one nobody finds.
 */
export function renderCurrentDate(now: Date): string {
  const iso = now.toISOString().slice(0, 10);
  const weekday = WEEKDAYS[now.getUTCDay()] ?? '';

  return [
    "## Today's date",
    '',
    `Today is ${weekday} ${iso} (UTC).`,
    '',
    'Resolve every date the traveller gives relative to this — "next weekend",',
    '"in June", "for my birthday" — and send tools absolute `YYYY-MM-DD` dates.',
    'Do not rely on your own sense of the current year; it is older than this',
    'conversation. If a request would land in the past, say so and offer the',
    'next occurrence instead of searching for it.',
  ].join('\n');
}

/** The agent's instructions with the date block appended. */
export function withCurrentDate(base: string, now: Date): string {
  return `${base}\n\n${renderCurrentDate(now)}`;
}
