/**
 * The travel-supply surface.
 *
 * The same shape as `travel-profile/index.ts`, and it will need the same
 * exclusion the moment stage 2 adds a server: `createTravelSupplyServer` will
 * **not** be re-exported here, because importing it pulls `MCPServer` and its
 * transports into every consumer of the barrel, and the agent — the largest one
 * — needs only the tools.
 *
 * Two rules are specific to this directory and both are enforced by
 * `__tests__/supply-boundaries.spec.ts`: **nothing outside
 * `src/mcp/travel-supply/` may import the simulation**, and nothing *inside*
 * `simulation/` may draw from `Math.random` or read the wall clock. The
 * catalogue is the part most likely to be replaced by a real provider, so it is
 * reachable only through `SupplySource` — and {@link createSimulatedSupplySource}
 * below is the one door, which is why that factory sits at the top level rather
 * than in `simulation/`.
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
  createSimulatedSupplySource,
  type SimulatedSupplyOptions,
} from './simulated-supply-source';
export {
  ACTIVITY_TIMES_OF_DAY,
  ActivityCategorySchema,
  ActivityOptionCardSchema,
  ActivityOptionSchema,
  ActivityTimeOfDaySchema,
  STAY_AVAILABILITY,
  STAY_KINDS,
  SearchActivitiesInputSchema,
  SearchStaysInputSchema,
  StayAvailabilitySchema,
  StayKindSchema,
  StayOptionCardSchema,
  StayOptionSchema,
  StaySelectionResumeSchema,
  StaySelectionSuspendSchema,
  toActivityCard,
  toStayCard,
  type ActivityCategory,
  type ActivityOption,
  type ActivityOptionCard,
  type ActivityTimeOfDay,
  type SearchActivitiesInput,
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
