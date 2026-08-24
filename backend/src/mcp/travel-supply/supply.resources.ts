import type {
  MCPServerResources,
  Resource,
  ResourceTemplate,
} from '@mastra/mcp';
import { z } from 'zod';

// Deep import rather than the `modules/users/dto` barrel, for the reason
// `supply.schemas.ts` records: this file is reachable from the stdio entry
// point, and the barrel pulls `nestjs-zod` and a type reference to the users
// repository into a subprocess that opens no connection.
import { INTERESTS } from '../../modules/users/dto/preferences.schema';

import { toBooking, type BookingStore } from './booking-store';
import type { SupplyContext, SupplySource } from './supply-source';
import {
  ACTIVITY_TIMES_OF_DAY,
  ActivityOptionCardSchema,
  BookingSchema,
  STAY_AVAILABILITY,
  STAY_KINDS,
  StayOptionCardSchema,
} from './supply.schemas';
import {
  BOOKING_RESOURCE_TEMPLATE,
  CATALOGUE_SCHEMA_RESOURCE_URI,
  DESTINATIONS_RESOURCE_URI,
  bookingIdFromUri,
  bookingResourceUri,
} from './travel-supply.constants';

/**
 * The supply server's readable context: where the catalogue covers, and what
 * the caller has reserved.
 *
 * **This is the second server on which the template-versus-enumeration finding
 * has to be honoured, which is the point of there being a second server.**
 * `resources/read` matches the requested URI against whatever `listResources`
 * last returned and answers `InvalidParams` otherwise, *before*
 * `getResourceContent` runs (`@mastra/mcp/dist/index.js:35366-35372`);
 * `resourceTemplates` is a **separate** handler (`:35409-35416`) that the read
 * path never consults. So `supply://bookings/{id}` needs both — the template,
 * for an honest protocol surface, and one concrete `supply://bookings/<id>` per
 * booking, or the template publishes a URI shape no client can ever read.
 *
 * The consequence is the same one `trip.resources.ts` carries: `listResources`
 * runs once per **read** as well as once per list, so this is a store query per
 * read rather than a cached list. Deliberate — a cache can serve a hold that
 * lapsed a second ago, and the source is bounded at `BOOKING_LIST_LIMIT`.
 *
 * `mimeType` and `uri` are copied from the `listResources` entry and never from
 * `getResourceContent` (`:35377-35395`), so a content callback cannot correct a
 * wrong declaration here.
 */

/**
 * The JSON Schema view of what the supply surface returns.
 *
 * Generated from the Zod schemas rather than written, so it cannot drift from
 * the validators that actually run — the same construction, and the same
 * reasoning, as `preferencesContract()` on the profile server.
 *
 * **`io: 'output'` for all three**, because these describe what a client will
 * *read back*. The vocabularies are the part worth serving separately: a search
 * result shows one value of `availability`, and only this says there are exactly
 * four and what they are, which is what tells a client how many cases it has to
 * render.
 */
function catalogueContract(): string {
  return JSON.stringify(
    {
      stay: z.toJSONSchema(StayOptionCardSchema, { io: 'output' }),
      activity: z.toJSONSchema(ActivityOptionCardSchema, { io: 'output' }),
      booking: z.toJSONSchema(BookingSchema, { io: 'output' }),
      vocabularies: {
        stayKind: STAY_KINDS,
        availability: STAY_AVAILABILITY,
        activityCategory: INTERESTS,
        timeOfDay: ACTIVITY_TIMES_OF_DAY,
      },
    },
    null,
    2,
  );
}

const STATIC_RESOURCES: Resource[] = [
  {
    uri: DESTINATIONS_RESOURCE_URI,
    name: 'Destinations',
    description:
      'Every city the simulated catalogue covers, with its country and centre ' +
      'coordinates. A search outside this list finds nothing.',
    mimeType: 'application/json',
  },
  {
    uri: CATALOGUE_SCHEMA_RESOURCE_URI,
    name: 'Catalogue schema',
    description:
      'JSON Schema for a stay, an activity and a booking, plus the closed ' +
      'vocabularies each enumerated field allows.',
    mimeType: 'application/schema+json',
  },
];

const BOOKING_RESOURCE_TEMPLATES: ResourceTemplate[] = [
  {
    uriTemplate: BOOKING_RESOURCE_TEMPLATE,
    name: 'Booking',
    description:
      'One hold or booking, with a snapshot of the option exactly as it was ' +
      'when it was reserved.',
    mimeType: 'application/json',
  },
];

export interface TravelSupplyResourceSources {
  source: SupplySource;
  bookings: BookingStore;
  /** Injected, never `new Date()` — a lapsed hold has to be freezable by a spec. */
  clock: () => Date;
  context: () => SupplyContext;
}

export function createTravelSupplyResources({
  source,
  bookings,
  clock,
  context,
}: TravelSupplyResourceSources): MCPServerResources {
  /**
   * One entry per reservation the caller can see.
   *
   * Returns `[]` rather than throwing on a failing store, for the invariant the
   * whole surface holds: a resource list that throws takes down `resources/read`
   * for the *static* resources too, since the read path re-lists first.
   */
  async function listBookingResources(): Promise<Resource[]> {
    try {
      const rows = await bookings.list(undefined, clock());

      return rows.map((booking) => ({
        uri: bookingResourceUri(booking.id),
        name: `${booking.status}: ${booking.option.name}`,
        description: `${booking.nights} nights from ${booking.checkIn}, ${booking.total} ${booking.currency}.`,
        mimeType: 'application/json',
      }));
    } catch {
      return [];
    }
  }

  return {
    // The static entry first, so a client rendering the list in order sees the
    // catalogue's coverage before whatever happens to be reserved.
    listResources: async () => [
      ...STATIC_RESOURCES,
      ...(await listBookingResources()),
    ],

    resourceTemplates: () => Promise.resolve(BOOKING_RESOURCE_TEMPLATES),

    getResourceContent: async ({ uri }) => {
      if (uri === CATALOGUE_SCHEMA_RESOURCE_URI) {
        return { text: catalogueContract() };
      }

      if (uri === DESTINATIONS_RESOURCE_URI) {
        // Read through the seam rather than from `data/destinations.ts`, so a
        // real provider bound here would serve *its* coverage with no change to
        // this file — and so that nothing outside the simulation's one door
        // imports the simulation (`supply-boundaries.spec.ts`).
        const destinations = await source.listDestinations(context());

        return { text: JSON.stringify({ destinations }, null, 2) };
      }

      const bookingId = bookingIdFromUri(uri);

      if (bookingId !== null) {
        const booking = await bookings.read(undefined, bookingId, clock());

        return {
          text: JSON.stringify(
            booking === null
              ? { error: `No booking ${bookingId}` }
              : toBooking(booking),
            null,
            2,
          ),
        };
      }

      // Unreachable through the protocol: `resources/read` matches the URI
      // against `listResources` and answers `InvalidParams` before this runs.
      // Kept because `MCPServer.readResource()` — the direct, non-protocol
      // accessor — performs no such check, and returning neither `text` nor
      // `blob` throws.
      return { text: JSON.stringify({ error: `Unknown resource: ${uri}` }) };
    },
  };
}
