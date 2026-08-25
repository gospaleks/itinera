/**
 * The travel-supply surface.
 *
 * The same shape as `travel-profile/index.ts`, including the exclusion:
 * `createTravelSupplyServer` is **not** re-exported here, because importing it
 * pulls `MCPServer` and its transports into every consumer of the barrel, and
 * the agent — the largest one — needs only the tools. The stdio entry point and
 * the compliance spec import it from `./travel-supply.server` directly, exactly
 * as their profile counterparts do.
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
export { toBooking, type BookingStore } from './booking-store';
export { createMemoryBookingStore } from './memory-booking-store';
export { createUserBookingStore } from './user-booking-store';
export {
  createDemoSupplyBinding,
  type DemoSupplyBinding,
} from './travel-supply.demo';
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
  isSelectionTool,
  selectionContractFor,
  type SelectionContract,
} from './selection';
export {
  ACTIVITY_TIMES_OF_DAY,
  ActivityCategorySchema,
  ActivityOptionCardSchema,
  ActivityOptionSchema,
  ActivityTimeOfDaySchema,
  BookingSchema,
  CheckAvailabilityInputSchema,
  ReserveOptionInputSchema,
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
  type Booking,
  type CheckAvailabilityInput,
  type ReserveOptionInput,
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
  BOOKING_LIST_LIMIT,
  BOOKING_RESOURCE_TEMPLATE,
  BOOKING_RESOURCE_URI_PREFIX,
  CHECK_AVAILABILITY_TOOL_ID,
  CHOOSE_STAY_PROMPT,
  CREATE_BOOKING_TOOL_ID,
  DEMO_SUPPLY_SEED,
  DESTINATIONS_RESOURCE_URI,
  HOLD_OPTION_TOOL_ID,
  HOLD_TTL_MINUTES,
  MAX_ACTIVITY_OPTIONS,
  MAX_STAY_OPTIONS,
  SEARCH_ACTIVITIES_TOOL_ID,
  SEARCH_STAYS_TOOL_ID,
  TRAVEL_SUPPLY_PROMPTS,
  TRAVEL_SUPPLY_RESOURCE_URIS,
  TRAVEL_SUPPLY_SERVER_ID,
  TRAVEL_SUPPLY_SERVER_NAME,
  TRAVEL_SUPPLY_SERVER_VERSION,
  TRAVEL_SUPPLY_TOOL_IDS,
  bookingIdFromUri,
  bookingResourceUri,
  type SelectionMode,
  type TravelSupplyPromptName,
  type TravelSupplyResourceUri,
  type TravelSupplyToolId,
} from './travel-supply.constants';
export {
  createTravelSupplyTools,
  type CheckAvailabilityOutput,
  type ReserveOptionOutput,
  type SearchActivitiesOutput,
  type SearchStaysOutput,
  type TravelSupplyToolOptions,
} from './travel-supply.tools';
