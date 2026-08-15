/**
 * The travel-profile MCP server, minus the server itself.
 *
 * `createTravelProfileServer` is **not** re-exported here. Importing it pulls
 * `MCPServer` and its transports into whatever imports the barrel, and the agent
 * — the largest consumer of this directory — needs only the tools. The stdio
 * entry point and the compliance spec import it directly from
 * `./travel-profile.server`, which is the same shape as `agent/tools/mcp-tools.ts`
 * deep-importing `../../mcp/mcp.constants` to stay clear of `McpModule`.
 *
 * The demo sources are exported and so are the real ones, but they live in
 * different files for a reason recorded on each: the stdio process must have no
 * import path to `UsersService` or `TripsService`.
 */
export {
  createTravelProfileTools,
  type TravelProfileOutput,
  type UpdatePreferencesOutput,
} from './profile.tools';
export {
  createTravelTripTools,
  type ListPastTripsOutput,
  type SaveTripOutput,
} from './trip.tools';
export {
  ELICITATION_TIMEOUT_MS,
  GET_TRAVELER_PROFILE_TOOL_ID,
  LIST_PAST_TRIPS_TOOL_ID,
  MCP_INSPECTOR_PACKAGE,
  PLAN_TRIP_PROMPT,
  PREFERENCES_SCHEMA_RESOURCE_URI,
  PROFILE_RESOURCE_URI,
  REFINE_ITINERARY_PROMPT,
  SAVE_TRIP_TOOL_ID,
  TRAVEL_PROFILE_PROMPTS,
  TRAVEL_PROFILE_RESOURCE_URIS,
  TRAVEL_PROFILE_SERVER_ID,
  TRAVEL_PROFILE_SERVER_NAME,
  TRAVEL_PROFILE_SERVER_VERSION,
  TRAVEL_PROFILE_TOOL_IDS,
  TRIP_LIST_LIMIT,
  TRIP_RESOURCE_TEMPLATE,
  TRIP_RESOURCE_URI_PREFIX,
  UPDATE_PREFERENCES_TOOL_ID,
  tripIdFromUri,
  tripResourceUri,
  type TravelProfilePromptName,
  type TravelProfileResourceUri,
  type TravelProfileToolId,
} from './travel-profile.constants';
export {
  DEMO_PROFILE,
  DEMO_TRIPS,
  createDemoProfileSource,
  createDemoTripSource,
} from './travel-profile.demo';
export {
  createUserProfileSource,
  createUserTripSource,
} from './travel-profile.source';
export type {
  TravelProfileSource,
  TravelTripSource,
} from './travel-profile.types';
