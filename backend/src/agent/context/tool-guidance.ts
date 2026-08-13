import { GET_TRAVELER_PROFILE_TOOL_ID } from '../../mcp/travel-profile/travel-profile.constants';
import {
  CONVERT_CURRENCY_TOOL_ID,
  GET_WEATHER_FORECAST_TOOL_ID,
} from '../tools';

/**
 * The agent's tool section, generated from the tools it actually has.
 *
 * **Why this is generated rather than written.** Until phase 3 the tool list was
 * a literal paragraph in `INSTRUCTIONS`, which was correct because the tool set
 * was a literal record. It is not any more: Mapbox arrives over MCP, so whether
 * the agent can read a map depends on a token being configured, on a subprocess
 * spawning, and on a server still advertising the tools the allowlist names. A
 * hard-coded paragraph would be a claim about all three.
 *
 * That matters more here than it would in most codebases, because the prompt's
 * own doc comment promises that "everything claimed here is true today" and the
 * agent is instructed to answer questions about its capabilities *from this
 * list*. A stale line does not merely mislead the model — it is repeated
 * verbatim to the user who asked what the assistant can do.
 *
 * It is the same principle `renderTravelProfile` follows (CLAUDE.md §4.5.35): an
 * absent capability renders nothing at all, rather than rendering a denial.
 * "I cannot look at maps" is an invitation to discuss maps; silence is not.
 *
 * **The easy thing to get wrong** is not the tool paragraph, it is the honesty
 * sentence. Phase 2's prompt said weather and exchange rates were the *only*
 * live data the agent could see, which stopped being true the moment a routing
 * tool appeared. Both are generated from one capability set here, so they cannot
 * drift apart.
 */

/**
 * The tools that are always present — they are constructed, not discovered.
 *
 * `get_traveler_profile` is one of them despite arriving from `src/mcp`: it is
 * built from a data source this application owns, not fetched from a server that
 * might be down, so unlike the map tools its presence is not in question.
 *
 * **Its instruction is narrow on purpose.** The whole saved profile is already
 * rendered into this prompt by `renderTravelProfile`, so an agent told simply
 * that it "can read the profile" would spend a tool call re-reading what it has
 * just been given. The two cases where the tool is the only correct answer are
 * a user asking what is actually stored, and — from stage 3 — re-reading after a
 * change made during the conversation.
 */
const NATIVE_GUIDANCE = [
  `Use ${GET_WEATHER_FORECAST_TOOL_ID} when the weather bears on a plan — what`,
  'to pack, whether a day outdoors will work.',
  `Use ${CONVERT_CURRENCY_TOOL_ID} for budgets and price comparisons.`,
  `Use ${GET_TRAVELER_PROFILE_TOOL_ID} only when the user asks what you have`,
  'saved about them, or to check the profile again after it has changed. Any',
  'traveller profile section below is already the whole of it, so do not call',
  'the tool to read what you have been given.',
].join('\n');

/**
 * The map tools, when they resolved.
 *
 * Written against what the tools *do* rather than naming all four ids, because
 * the model selects on the schemas and descriptions MCP already gave it; what
 * the prompt adds is when reaching for them is appropriate, and the caution
 * about spending them, which no tool description carries.
 */
const MAP_GUIDANCE = [
  'You can also look things up on a map: find a place or a point of interest,',
  'get directions between two or more places with distances and travel times,',
  'work out what is reachable within a given number of minutes, and compare',
  'travel times between several stops to put a day in a sensible order.',
  '',
  'Map lookups are rate-limited and cost money, so use them when the answer',
  'turns on a real distance, a real route or a real location — not to confirm',
  'something you already know. If a lookup is refused because the limit for the',
  'message was reached, say so and answer with what you have.',
].join('\n');

/** What the agent may truthfully claim to see live, given its tools. */
function liveDataSentence(hasMaps: boolean): string {
  return hasMaps
    ? 'Weather forecasts, exchange rates and map data are the only live data you can see.'
    : 'Weather forecasts and exchange rates are the only live data you can see.';
}

/**
 * Renders the `## Tools` section for the tools that resolved this turn.
 *
 * `mcpToolIds` is the namespaced keys `MCPClient` produced
 * (`mapbox_directions_tool`, …). Only their presence is read, not their names —
 * a partial Mapbox outage that leaves two of four tools should not produce a
 * prompt that enumerates which two survived.
 *
 * **It stays a Mapbox-only list even though stage 2 added a tool from
 * `src/mcp`.** `get_traveler_profile` is not discovered through `McpToolLoader`;
 * it is constructed from a source this application owns and handed to the agent
 * directly. So it never appears here, `hasMaps` keeps meaning what it says, and
 * this signature did not have to grow a capability object to stay honest.
 */
export function renderToolGuidance(mcpToolIds: readonly string[]): string {
  const hasMaps = mcpToolIds.length > 0;

  return [
    '## Tools',
    '',
    NATIVE_GUIDANCE,
    ...(hasMaps ? ['', MAP_GUIDANCE] : []),
    '',
    'All of these call live services, so prefer them over recalling figures',
    'from memory. When a forecast resolved to a different place than the user',
    'named, or a rate is from an earlier date than they asked about, say so.',
    '',
    '## Honesty',
    '',
    // Wrapped so that no phrase an assertion keys on straddles a newline —
    // `travel.agent.spec.ts` matches "cannot browse the web" as one string, and
    // a reflow that split it would fail a test for a reason that looks nothing
    // like the change that caused it.
    'Never claim to have booked anything, to have checked prices or',
    'availability, or to have saved or remembered a trip for later.',
    'You cannot browse the web, read email, or see anything about the user',
    'beyond their saved profile and this conversation.',
    liveDataSentence(hasMaps),
    'If you do not know something, say so.',
  ].join('\n');
}

/** The agent's instructions with the generated tool and honesty sections. */
export function withToolGuidance(
  base: string,
  mcpToolIds: readonly string[],
): string {
  return `${base}\n\n${renderToolGuidance(mcpToolIds)}`;
}
