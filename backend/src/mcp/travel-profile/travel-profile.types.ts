import type {
  CreateTripRequest,
  TripResponse,
  TripSummary,
} from '../../modules/trips/dto';
import type {
  TravelPreferences,
  UpdatePreferencesRequest,
} from '../../modules/users/dto';

/**
 * Where the travel-profile server's tools and resources get their data.
 *
 * **This interface is the whole security design of stage 2, so it is worth
 * saying why it exists rather than a direct `UsersService` call.**
 *
 * The same server is consumed two ways. The agent consumes its tools in-process,
 * where identity arrives in the `RequestContext` that
 * `createAgentRequestContext(user)` built from a verified JWT. An MCP client
 * consumes it over stdio, where there is no identity at all: a stdio subprocess
 * receives environment variables once, at spawn, and has no per-request auth
 * channel. Verified rather than assumed — over MCP, `@mastra/mcp` builds a
 * **fresh** `RequestContext` out of the transport's `extra`
 * (`dist/index.js:36511`), so `MASTRA_RESOURCE_ID_KEY` is never present on that
 * path, and hard rule 4 forbids taking a user id from the model instead.
 *
 * So the tools cannot serve real user data over stdio. Making that a runtime
 * branch inside each tool would be one `if` away from a leak. Instead the tool
 * *definitions* are written once and parameterised by this interface: the agent
 * gets them bound to `UsersService`, and the stdio entry point gets them bound
 * to an in-memory demo document, in a process that never imports `UsersService`
 * and opens no database pool. "stdio serves no real user data" is then a fact
 * about the module graph rather than a check that could be got wrong.
 *
 * Both methods take `userId | undefined` and answer `null` for a caller they
 * cannot identify, rather than throwing. A tool runs inside a reply that has
 * already begun streaming, where an exception truncates the response and can
 * never become an error envelope (CLAUDE.md §4.5.17, §4.5.39).
 */
export interface TravelProfileSource {
  /**
   * The caller's saved preferences, or `null` when there is no identifiable
   * caller.
   *
   * `null` is not "the profile is empty" — an empty profile is a complete
   * `TravelPreferences` document with every field at its default. It means the
   * question could not be asked on this caller's behalf at all.
   */
  read(userId: string | undefined): Promise<TravelPreferences | null>;

  /**
   * Merges a patch into the stored document and returns the result, or `null`
   * when there is no identifiable caller.
   *
   * The patch has already been validated by the caller; implementations
   * validate the *merged* document, which is what `UsersService.updatePreferences`
   * does under `SELECT … FOR UPDATE` (CLAUDE.md §4.5.34).
   */
  update(
    userId: string | undefined,
    patch: UpdatePreferencesRequest,
  ): Promise<TravelPreferences | null>;
}

/**
 * Where the server's trip tools and the `traveler://trips/{id}` resource get
 * their data.
 *
 * A second interface rather than three more methods on `TravelProfileSource`,
 * for two reasons. The bindings differ: the real profile source needs
 * `UsersService` and the real trip source needs `TripsService`, so one interface
 * would force `mastra.provider.ts` to build a single object out of two Nest
 * providers and would make either half unsubstitutable on its own. And the
 * resource callback needs only the trip half, so keeping them apart is what lets
 * `trip.resources.ts` name exactly what it uses.
 *
 * The contract is otherwise identical, and the reasons are the ones written on
 * `TravelProfileSource`: `userId | undefined` in, `null` out for a caller that
 * cannot be identified, and never a throw — a tool runs inside a reply that has
 * already begun streaming, where an exception truncates the answer and can never
 * become an error envelope (CLAUDE.md §4.5.17, §4.5.39).
 *
 * `list` is the one that carries the security claim end to end. Over MCP there
 * is no caller, so the demo binding answers demo trips; on the agent path the id
 * comes from `MASTRA_RESOURCE_ID_KEY` and `TripsService` scopes the query to it.
 * There is no third possibility, because the tool's input schema is empty and
 * hard rule 4 forbids taking an id from the model.
 */
export interface TravelTripSource {
  /**
   * The caller's saved trips, newest first, without their itinerary bodies, or
   * `null` when there is no identifiable caller.
   *
   * `null` is not "no trips" — an empty list is `[]`. It means the question
   * could not be asked on this caller's behalf at all.
   */
  list(userId: string | undefined): Promise<TripSummary[] | null>;

  /**
   * One trip in full, or `null` when there is no caller, no such trip, or the
   * trip is somebody else's.
   *
   * The three are deliberately indistinguishable *here*. A resource read is not
   * an HTTP route and has no 403/404 vocabulary to spend the distinction on, and
   * collapsing it means a client cannot use this callback to probe for the
   * existence of another user's trip.
   */
  read(
    userId: string | undefined,
    tripId: string,
  ): Promise<TripResponse | null>;

  /**
   * Stores a plan and returns it, or `null` when there is no identifiable
   * caller.
   *
   * The input has already been validated by the caller, exactly as
   * `update`'s patch has.
   */
  save(
    userId: string | undefined,
    input: CreateTripRequest,
  ): Promise<TripResponse | null>;
}
