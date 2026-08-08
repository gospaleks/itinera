import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  ACCOMMODATION_TYPES,
  AVOID_MAX_ENTRIES,
  AVOID_MAX_LENGTH,
  BUDGET_TIERS,
  CurrencyCodeSchema,
  DIETARY,
  IataCodeSchema,
  INTERESTS,
  MOBILITY,
  MORNINGS,
  PACES,
  TravelPreferencesSchema,
} from './preferences.schema';

/**
 * A partial patch of the travel profile.
 *
 * Written out field by field rather than derived from `TravelPreferencesSchema`
 * with `.partial()`, because the two schemas disagree on two points that a
 * derivation would quietly get wrong:
 *
 * 1. **No defaults.** Every field in the stored schema carries one. Applied to a
 *    patch they would materialise absent keys, and the merge would overwrite
 *    stored answers with `null` for every field the caller did not send — the
 *    opposite of what a PATCH means.
 * 2. **Lists are not nullable.** A scalar is cleared with `null`; a list is
 *    cleared with `[]`, which is how a client editing a multi-select sends "none
 *    selected" anyway. `null` for a list would have to be mapped back to `[]`
 *    somewhere, and the somewhere is what this avoids.
 *
 * `schemaVersion` is absent by design: it is the server's to write. Sending it is
 * `VALIDATION_FAILED`, which `strictObject` gives for free along with the closed
 * schema the stage requires.
 */
export const UpdatePreferencesRequestSchema = z
  .strictObject({
    homeCity: z.string().trim().min(1).max(80).nullable().optional(),
    homeAirport: IataCodeSchema.nullable().optional(),

    budgetTier: z.enum(BUDGET_TIERS).nullable().optional(),
    currency: CurrencyCodeSchema.nullable().optional(),

    interests: z.array(z.enum(INTERESTS)).max(INTERESTS.length).optional(),

    pace: z.enum(PACES).nullable().optional(),
    mornings: z.enum(MORNINGS).nullable().optional(),

    dietary: z.array(z.enum(DIETARY)).max(DIETARY.length).optional(),

    accommodationType: z.enum(ACCOMMODATION_TYPES).nullable().optional(),
    mobility: z.enum(MOBILITY).nullable().optional(),

    avoid: z
      .array(z.string().trim().min(1).max(AVOID_MAX_LENGTH))
      .max(AVOID_MAX_ENTRIES)
      .optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, {
    // The same reason `PATCH /users/me` rejects an empty body: a request that
    // asks for nothing is a mistake worth reporting, not a 200 that did nothing.
    message: 'Provide at least one field to update',
  });

export type UpdatePreferencesRequest = z.infer<
  typeof UpdatePreferencesRequestSchema
>;

export class UpdatePreferencesRequestDto extends createZodDto(
  UpdatePreferencesRequestSchema,
) {}

/**
 * What both preferences routes answer with.
 *
 * The stored schema itself, and there is no `toPreferencesResponse` mapper beside
 * it. The rule it would satisfy exists because a Drizzle row carries `Date`
 * objects that `z.iso.datetime()` rejects (docs/03-backend-conventions.md §3);
 * here the service hands back a document `TravelPreferencesSchema` has already
 * parsed, so a mapper would be the identity function and would only obscure that
 * the stored shape and the served shape are deliberately the same one.
 */
export const PreferencesResponseSchema = TravelPreferencesSchema;

export type PreferencesResponse = z.infer<typeof PreferencesResponseSchema>;

export class PreferencesResponseDto extends createZodDto(
  PreferencesResponseSchema,
) {}
