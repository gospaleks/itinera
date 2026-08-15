import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { TripStatusSchema } from './trip.dto';

/**
 * Renaming a trip, or moving it through its life.
 *
 * **The itinerary itself is not patchable here, and that is the whole shape of
 * the write model.** There is exactly one way the plan inside a trip changes:
 * the agent proposes a new one and the user approves it through
 * `POST /agent/chat/approval`. A `PATCH` that could rewrite `itinerary` would be
 * a second door into the same document that skips the approval gate — the gate
 * being the point of stage 3.
 *
 * `strictObject` plus the `refine`, for the reasons
 * `UpdatePreferencesRequestSchema` gives: an unknown key is a 400 rather than a
 * silent no-op, and a body that asks for nothing is a mistake worth reporting
 * rather than a 200 that did nothing.
 */
export const UpdateTripRequestSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(120).optional(),
    status: TripStatusSchema.optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, {
    message: 'Provide at least one field to update',
  });

export type UpdateTripRequest = z.infer<typeof UpdateTripRequestSchema>;

export class UpdateTripRequestDto extends createZodDto(
  UpdateTripRequestSchema,
) {}
