import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { ItineraryInputSchema } from './itinerary.schema';

/**
 * Saving a trip.
 *
 * **One schema, two very different callers**, and that is deliberate:
 * `POST /trips` validates a request body against it, and the agent's `save_trip`
 * tool uses it as its `inputSchema`. Both therefore accept exactly the same
 * document, so a plan the agent could save is one the API could save and the
 * other way round — which is what makes "the database is the source of truth"
 * mean one truth rather than two shapes of it.
 *
 * `strictObject`, so a body or a model-supplied argument carrying `userId` is
 * rejected rather than silently ignored. That is hard rule 4 as a property of
 * the schema instead of a check somebody has to remember, exactly as
 * `UpdatePreferencesRequestSchema` does it.
 *
 * `status` is absent on purpose. A newly saved trip is a `draft`, which the
 * column defaults to; letting the creator pick a status would let the agent mark
 * a plan `completed` on the way in.
 *
 * **`schemaVersion` is absent for the same family of reasons, plus one that is
 * not a matter of taste.** It is the server's field, exactly as it is for
 * preferences (CLAUDE.md §4.5.29), so a caller sending one is a 400 rather than
 * an ignored key. The reason it stopped being optional to get this right is on
 * `ItineraryInputSchema`: as a `z.literal(1)` it reached Gemini as
 * `enum: [1]`, which that API rejects outright — so while it was in this schema,
 * **no turn against the real model could run at all**.
 */
export const CreateTripRequestSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe('What to call this trip in a list, e.g. "Rim, septembar".'),
  itinerary: ItineraryInputSchema,
});

export type CreateTripRequest = z.infer<typeof CreateTripRequestSchema>;

export class CreateTripRequestDto extends createZodDto(
  CreateTripRequestSchema,
) {}
