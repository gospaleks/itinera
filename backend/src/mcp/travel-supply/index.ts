/**
 * The travel-supply surface.
 *
 * The same shape as `travel-profile/index.ts`, and it will need the same
 * exclusion the moment stage 2 adds a server: `createTravelSupplyServer` will
 * **not** be re-exported here, because importing it pulls `MCPServer` and its
 * transports into every consumer of the barrel, and the agent — the largest one
 * — needs only the tools.
 *
 * One rule is specific to this directory and is enforced by a spec:
 * **nothing outside `src/mcp/travel-supply/` may import the simulation.** The
 * catalogue is the part most likely to be replaced by a real provider, so it is
 * reachable only through `SupplySource`. `simulation/` arrives in stage 1;
 * `__tests__/import-boundary.spec.ts` guards it now, before there is anything to
 * guard, for the same reason `no-math-random.spec.ts` does.
 */
export type {
  AvailabilityQuery,
  SupplyContext,
  SupplyDestination,
  SupplyReservation,
  SupplyReservationRequest,
  SupplySource,
} from './supply-source';
export {
  STAY_AVAILABILITY,
  STAY_KINDS,
  SearchStaysInputSchema,
  StayAvailabilitySchema,
  StayKindSchema,
  StayOptionCardSchema,
  StayOptionSchema,
  StaySelectionResumeSchema,
  StaySelectionSuspendSchema,
  toStayCard,
  type SearchStaysInput,
  type StayAvailability,
  type StayKind,
  type StayOption,
  type StayOptionCard,
  type StaySelectionResume,
  type StaySelectionSuspend,
} from './supply.schemas';
export {
  MAX_STAY_OPTIONS,
  SEARCH_STAYS_TOOL_ID,
  TRAVEL_SUPPLY_TOOL_IDS,
  type SelectionMode,
  type TravelSupplyToolId,
} from './travel-supply.constants';
export {
  createTravelSupplyTools,
  type SearchStaysOutput,
  type TravelSupplyToolOptions,
} from './travel-supply.tools';
