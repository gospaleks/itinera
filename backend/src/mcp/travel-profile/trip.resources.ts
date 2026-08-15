import type {
  Resource,
  ResourceTemplate,
} from '@modelcontextprotocol/sdk/types.js';

import {
  TRIP_RESOURCE_TEMPLATE,
  tripIdFromUri,
  tripResourceUri,
} from './travel-profile.constants';
import type { TravelTripSource } from './travel-profile.types';

/**
 * The trips half of this server's readable context.
 *
 * **A template alone would have been a capability that always fails, and that is
 * the finding this file exists to encode.** `resources/templates/list` is served
 * by its own handler (`ListResourceTemplatesRequestSchema`,
 * `@mastra/mcp/dist/index.js:35409-35416`), while `resources/read` looks the
 * requested URI up in whatever `listResources` last returned and answers
 * `InvalidParams` for anything else, *before* `getResourceContent` runs
 * (`:35366-35372`). The two handlers never consult each other. So advertising
 * `traveler://trips/{id}` and stopping there publishes a URI shape no client can
 * ever read.
 *
 * The server therefore does both: the template says what the shape *is*, and
 * `listTripResources` enumerates one concrete entry per saved trip so each of
 * them is actually readable. Stage 2 withheld the template precisely because the
 * second half was impossible with no `trips` table
 * (`travel-profile.constants.ts`, `TRIP_RESOURCE_TEMPLATE`).
 *
 * `listResources` is called on **every** read, so this enumeration runs once per
 * read as well as once per list. That is a query per read rather than a cached
 * one, and it is the right trade: the alternative is a cache that can serve a
 * trip the user deleted a second ago, and the source is bounded at
 * `TRIP_LIST_LIMIT`.
 */

/** The shape, for `resources/templates/list`. */
export const TRIP_RESOURCE_TEMPLATES: ResourceTemplate[] = [
  {
    uriTemplate: TRIP_RESOURCE_TEMPLATE,
    name: 'Saved trip',
    description:
      'One saved itinerary in full: destination, dates, and a day by day list ' +
      'of what to do, where and roughly when. The concrete URIs are also ' +
      'enumerated by resources/list, one per trip.',
    mimeType: 'application/json',
  },
];

/**
 * One `Resource` entry per trip the source can see.
 *
 * Answers `[]` rather than throwing when the source cannot identify a caller or
 * fails: a resource list that errors takes the *profile* resources down with it,
 * since `listResources` returns one array for the whole server. Absent trips
 * degrade to a server that advertises two resources instead of four, which is
 * exactly what an unconfigured or unreachable source should look like.
 */
export async function listTripResources(
  source: TravelTripSource,
): Promise<Resource[]> {
  let trips;

  try {
    // No caller: over stdio there is none, and the demo source answers anyway.
    // The `null` arm is reachable only if this server is ever mounted on a
    // transport that does carry identity — stage 7 — where it fails closed.
    trips = await source.list(undefined);
  } catch {
    return [];
  }

  if (!trips) {
    return [];
  }

  return trips.map((trip) => ({
    uri: tripResourceUri(trip.id),
    name: trip.title,
    description:
      `${trip.destination ?? 'Destination not recorded'}` +
      `${trip.startDate ? `, from ${trip.startDate}` : ''}` +
      `, ${trip.dayCount} day(s), ${trip.status}.`,
    mimeType: 'application/json',
  }));
}

/**
 * The content of one trip resource, or `null` when the URI is not a trip URI.
 *
 * `null` rather than an error object, so `getResourceContent` can fall through
 * to its own unknown-resource branch and there is one place that decides what an
 * unrecognised URI looks like.
 */
export async function readTripResource(
  source: TravelTripSource,
  uri: string,
): Promise<string | null> {
  const tripId = tripIdFromUri(uri);

  if (!tripId) {
    return null;
  }

  try {
    const trip = await source.read(undefined, tripId);

    return JSON.stringify(trip ?? { error: 'No such trip' }, null, 2);
  } catch {
    return JSON.stringify({ error: 'The trip could not be read' }, null, 2);
  }
}
