import type { MCPServerResources, Resource } from '@mastra/mcp';
import { z } from 'zod';

import {
  ACCOMMODATION_TYPES,
  BUDGET_TIERS,
  DIETARY,
  INTERESTS,
  MOBILITY,
  MORNINGS,
  PACES,
  PREFERENCES_SCHEMA_VERSION,
  TravelPreferencesSchema,
  UpdatePreferencesRequestSchema,
} from '../../modules/users/dto';
import {
  TRIP_RESOURCE_TEMPLATES,
  listTripResources,
  readTripResource,
} from './trip.resources';
import {
  PREFERENCES_SCHEMA_RESOURCE_URI,
  PROFILE_RESOURCE_URI,
} from './travel-profile.constants';
import type {
  TravelProfileSource,
  TravelTripSource,
} from './travel-profile.types';

/**
 * The server's readable context: the profile, the rules the profile obeys, and
 * — since stage 5 — one entry per saved trip.
 *
 * The trips half is in `trip.resources.ts`; this file declares the two static
 * resources and composes both into the single `MCPServerResources` the protocol
 * expects.
 *
 * **Why two static resources and not the pair plan 03 names.** The plan asks for
 * `traveler://profile` and `traveler://preferences`. In this data model those
 * are the same document — `travel_profiles` has held nothing but the preferences
 * jsonb since `home_city` was dropped in migration 0002 — so the pair would
 * serve identical JSON under two URIs. The schema resource is the one thing a
 * client genuinely cannot derive from the profile: what values are legal, and
 * what shape a write must take.
 *
 * **Nothing in `src/` reads either of them.** Resources are context *for an MCP
 * client*, and this project's own agent gets its profile through dynamic
 * instructions instead — a decision made in phase 2 stage 4 and unchanged here,
 * because a resource the model must choose to read is a profile that arrives too
 * late (`agent/context/profile-injection.ts`). They exist because the thesis
 * claims all three MCP primitives and because an Inspector session is how that
 * claim is proven.
 */

/**
 * The JSON Schema view of the preferences contract.
 *
 * Generated from the Zod schemas rather than written, so it cannot drift from
 * the validator that actually runs. Two schemas, because a client needs both:
 * `document` is what it will read back, `patch` is what `update_preferences`
 * accepts — and they differ in ways that matter (no defaults on a patch, lists
 * cleared with `[]` rather than `null`, `schemaVersion` server-owned).
 *
 * **`io: 'output'` for both, deliberately.** The input view is taken *before*
 * the normalising transforms, so `CurrencyCodeSchema` loses its `^[A-Z]{3}$`
 * pattern there and the document would advertise a plain string. Since the
 * schema normalises anyway — `rsd` is accepted and stored as `RSD` — the output
 * view is the more truthful description of what a field holds.
 */
function preferencesContract(): string {
  return JSON.stringify(
    {
      schemaVersion: PREFERENCES_SCHEMA_VERSION,
      document: z.toJSONSchema(TravelPreferencesSchema, { io: 'output' }),
      patch: z.toJSONSchema(UpdatePreferencesRequestSchema, { io: 'output' }),
      vocabularies: {
        budgetTier: BUDGET_TIERS,
        interests: INTERESTS,
        pace: PACES,
        mornings: MORNINGS,
        dietary: DIETARY,
        accommodationType: ACCOMMODATION_TYPES,
        mobility: MOBILITY,
      },
    },
    null,
    2,
  );
}

/**
 * The resources, and the only place their metadata is declared.
 *
 * `mimeType` matters more than it looks: `resources/read` copies it, and the
 * resource's `uri`, from the entry returned by `listResources` — never from
 * `getResourceContent` (`@mastra/mcp/dist/index.js:35377-35395`). So a content
 * callback cannot correct a wrong declaration here.
 */
const STATIC_RESOURCES: Resource[] = [
  {
    uri: PROFILE_RESOURCE_URI,
    name: 'Traveller profile',
    description:
      'The traveller’s saved preferences: home city and airport, budget, ' +
      'interests, pace, dietary needs, accommodation, mobility and things to avoid.',
    mimeType: 'application/json',
  },
  {
    uri: PREFERENCES_SCHEMA_RESOURCE_URI,
    name: 'Preferences schema',
    description:
      'JSON Schema for the stored profile and for an accepted patch, plus the ' +
      'closed vocabularies each enumerated field allows.',
    mimeType: 'application/schema+json',
  },
];

/**
 * The server's `MCPServerResources`, composed from both halves.
 *
 * One object, because the protocol has one `listResources` and one
 * `getResourceContent` for the whole server. The trips half lives in
 * `trip.resources.ts` and is composed here rather than inlined, so the
 * template-versus-enumeration finding it encodes stays readable.
 */
export function createTravelProfileResources(
  profile: TravelProfileSource,
  trips: TravelTripSource,
): MCPServerResources {
  return {
    // The static pair first, so a client rendering the list in order sees the
    // profile before the trips whatever the trip count is.
    listResources: async () => [
      ...STATIC_RESOURCES,
      ...(await listTripResources(trips)),
    ],

    resourceTemplates: () => Promise.resolve(TRIP_RESOURCE_TEMPLATES),

    getResourceContent: async ({ uri }) => {
      if (uri === PREFERENCES_SCHEMA_RESOURCE_URI) {
        return { text: preferencesContract() };
      }

      const trip = await readTripResource(trips, uri);

      if (trip !== null) {
        return { text: trip };
      }

      if (uri === PROFILE_RESOURCE_URI) {
        // Over stdio there is no caller and the demo source answers regardless.
        // The `null` arm is reachable only if this server is ever mounted on a
        // transport that does carry identity — stage 7 — and it fails closed
        // rather than serving somebody else's document.
        const document = await profile.read(undefined);

        return {
          text: JSON.stringify(
            document ?? { error: 'No profile available' },
            null,
            2,
          ),
        };
      }

      // Unreachable through the protocol: `resources/read` matches the URI
      // against `listResources` and answers `InvalidParams` before this runs.
      // Kept because `MCPServer.readResource()` — the direct, non-protocol
      // accessor — does not perform that check, and returning neither `text` nor
      // `blob` throws.
      return { text: JSON.stringify({ error: `Unknown resource: ${uri}` }) };
    },
  };
}
