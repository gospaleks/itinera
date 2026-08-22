// Deep imports rather than the `../../mcp` barrel, for the reason
// `agent/tools/mcp-tools.ts` records: the barrel exports `McpModule`, which
// pulls `MCPClient` and its transports into every module that renders a prompt.
import { MAPBOX_SERVER_NAME, serverNameOf } from '../../mcp/mcp.constants';
import {
  GET_TRAVELER_PROFILE_TOOL_ID,
  LIST_PAST_TRIPS_TOOL_ID,
  SAVE_TRIP_TOOL_ID,
} from '../../mcp/travel-profile/travel-profile.constants';
import { SEARCH_STAYS_TOOL_ID } from '../../mcp/travel-supply/travel-supply.constants';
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
  `Use ${LIST_PAST_TRIPS_TOOL_ID} when the user mentions a trip they saved`,
  'earlier, or asks what plans they have. It returns summaries, not the full',
  'plans.',
  `Use ${SAVE_TRIP_TOOL_ID} when the user wants to keep an itinerary you have`,
  'built. Send the whole plan, not a fragment: each call stores a new trip and',
  'nothing merges it with an earlier one. The user is shown the plan for',
  'confirmation before it is written, so propose the save once rather than',
  'asking first, and do not say it is saved until the tool says so.',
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

/**
 * The accommodation search, when the supply feature is on.
 *
 * The two instructions that are not derivable from the tool's own description:
 * that the pause is the *traveller's* decision and the model must not talk past
 * it, and that a flagged option is worth saying out loud. A simulation with
 * deliberate failure cases is pointless if the agent quietly drops the one
 * option that is over budget instead of explaining it.
 */
const SUPPLY_GUIDANCE = [
  `Use ${SEARCH_STAYS_TOOL_ID} when the traveller wants somewhere to stay and`,
  'has given a place and dates. It shows them the options and waits for them to',
  'pick one, so do not choose on their behalf, do not describe the options again',
  'in your reply, and do not search a second time before they have answered.',
  'When an option is flagged as sold out, over budget or short of its minimum',
  'stay, say so plainly rather than leaving it out.',
].join('\n');

/** What the agent may truthfully claim to see live, given its tools. */
function liveDataSentence(hasMaps: boolean, hasSupply: boolean): string {
  const live = [
    'Weather forecasts',
    'exchange rates',
    ...(hasMaps ? ['map data'] : []),
  ];

  const sentence = `${live.slice(0, -1).join(', ')} and ${live[live.length - 1]} are the only live data you can see.`;

  // The supply catalogue is emphatically *not* live data, so it is named in its
  // own sentence rather than added to that list. Saying "simulated" once, here,
  // is what stops the agent presenting a generated price as a real one — the
  // same reason `save_trip` shipping made the old "never claim to have saved a
  // trip" line a lie that would have been repeated to users verbatim.
  return hasSupply
    ? `${sentence}\nPlaces to stay come from a simulated catalogue: the prices and availability are realistic but invented, and you must say so if the traveller might take them for real offers.`
    : sentence;
}

/**
 * Renders the `## Tools` section for the tools that resolved this turn.
 *
 * `mcpToolIds` is the namespaced keys `MCPClient` produced
 * (`mapbox_directions_tool`, …). *Which* Mapbox tools survived is still not
 * read — a partial outage that leaves two of four should not produce a prompt
 * that enumerates which two — but *which server* they came from now is, and
 * that is a correction rather than a refinement.
 *
 * **`hasMaps` used to be `mcpToolIds.length > 0`**, which was a safe reading of
 * "any MCP tool implies Mapbox" only while Mapbox was the only server this
 * client connected to. Stage 4 adds a Frankfurter server, and a load that
 * resolves the currency twin but not Mapbox — the ordinary state of the
 * measurement harness, and of any run with no Mapbox token — would have
 * produced a prompt claiming map capability the agent did not have. Since the
 * prompt promises that everything claimed in it is true today, and the agent is
 * told to answer capability questions *from this list*, that sentence would
 * have been repeated verbatim to a user who asked what the assistant can do.
 *
 * **`get_traveler_profile` still never appears here** even though it lives under
 * `src/mcp`: it is not discovered through `McpToolLoader`, it is constructed
 * from a source this application owns and handed to the agent directly.
 */
export function renderToolGuidance(mcpToolIds: readonly string[]): string {
  const hasMaps = mcpToolIds.some(
    (id) => serverNameOf(id) === MAPBOX_SERVER_NAME,
  );

  // Keyed on the tool being present, never on `SUPPLY_PROVIDER` — the prompt is
  // generated from what resolved, and reading configuration here would let the
  // two disagree in exactly the way `hasMaps` was corrected to prevent. The
  // supply ids reach this function through the same list as the MCP ones,
  // because `createTravelSupplyTools` returns `{}` when the feature is off.
  const hasSupply = mcpToolIds.includes(SEARCH_STAYS_TOOL_ID);

  return [
    '## Tools',
    '',
    NATIVE_GUIDANCE,
    ...(hasMaps ? ['', MAP_GUIDANCE] : []),
    ...(hasSupply ? ['', SUPPLY_GUIDANCE] : []),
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
    //
    // **"or to have saved or remembered a trip for later" used to be part of
    // the first sentence, and it was removed by phase 3 stage 5.** It stopped
    // being true the moment `save_trip` shipped, and a stale line here is not a
    // private inaccuracy: the prompt above tells the agent to answer capability
    // questions from this block, so it would have been repeated verbatim to a
    // user asking whether their plan could be kept. What remains is the half
    // that is still true — nothing is ever booked and no price or availability
    // is ever checked.
    // **The second half of this sentence goes when the supply tools arrive**,
    // and for the third time now: "or to have saved a trip" went in stage 5,
    // and "or to have checked prices or availability" goes here, because
    // `search_stays` does check both — against a simulated catalogue, which is
    // what the honesty sentence below then has to say instead. Never claiming
    // to have *booked* remains true until stage 4 and is true even after it,
    // since a booking there is a row rather than a reservation anywhere.
    ...(hasSupply
      ? ['Never claim to have booked anything anywhere.']
      : [
          'Never claim to have booked anything, or to have checked prices or',
          'availability.',
        ]),
    'You cannot browse the web, read email, or see anything about the user',
    'beyond their saved profile, their saved trips, and this conversation.',
    liveDataSentence(hasMaps, hasSupply),
    'If you do not know something, say so.',
  ].join('\n');
}

/**
 * The agent's instructions with the generated tool and honesty sections.
 *
 * `toolIds` is every *discovered or optional* tool the agent resolved this turn
 * — the namespaced MCP keys and, since plan 05, the supply tool ids. The always
 * present ones are not in it and never were: they are constructed rather than
 * discovered, so their presence is not a question this function has to ask.
 */
export function withToolGuidance(
  base: string,
  toolIds: readonly string[],
): string {
  return `${base}\n\n${renderToolGuidance(toolIds)}`;
}
