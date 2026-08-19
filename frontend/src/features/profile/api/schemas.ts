import { z } from "zod"

import {
  DisplayNameSchema,
  NewPasswordSchema,
} from "@/features/auth/api/schemas"

/**
 * The travel-preferences document.
 *
 * A **mirror** of the backend's `TravelPreferencesSchema`
 * (`backend/src/modules/users/dto/preferences.schema.ts`), including its
 * vocabularies, and it is meant to be updated in the same change that changes
 * that file — both halves live in this repository, so a strict enum here is the
 * boundary validation plan 04 D5 asks for rather than a hostage to a deployment
 * ordering.
 *
 * Two properties of the document are load-bearing and easy to lose:
 *
 * - **It is dense.** Every field is always present. An unset scalar is `null`
 *   and an unset list is `[]` — never `undefined`, and a list is never `null`.
 *   That is what lets a reader show "not set" without asking whether the key
 *   exists (CLAUDE.md §4.5.28).
 * - **`schemaVersion` is the server's.** It is read here and never sent; the
 *   patch schema rejects it.
 *
 * There are **eleven** preference fields, not the ten plan 04 lists — it omits
 * `homeAirport` (§4.8.22).
 */

export const BUDGET_TIERS = ["budget", "mid", "comfort"] as const
export const INTERESTS = [
  "food",
  "culture",
  "history",
  "nature",
  "nightlife",
  "art",
  "shopping",
  "sport",
] as const
export const PACES = ["relaxed", "moderate", "packed"] as const
export const MORNINGS = ["early", "late"] as const
export const DIETARY = [
  "vegetarian",
  "vegan",
  "halal",
  "kosher",
  "gluten_free",
  "lactose_free",
  "nut_allergy",
] as const
export const ACCOMMODATION_TYPES = ["hotel", "apartment", "hostel"] as const
export const MOBILITY = ["low", "moderate", "high"] as const

export const TravelPreferencesSchema = z.object({
  schemaVersion: z.number().int(),
  homeCity: z.string().nullable(),
  /** IATA, upper-cased by the server. */
  homeAirport: z.string().nullable(),
  budgetTier: z.enum(BUDGET_TIERS).nullable(),
  /** ISO 4217, upper-cased by the server. */
  currency: z.string().nullable(),
  interests: z.array(z.enum(INTERESTS)),
  pace: z.enum(PACES).nullable(),
  mornings: z.enum(MORNINGS).nullable(),
  dietary: z.array(z.enum(DIETARY)),
  accommodationType: z.enum(ACCOMMODATION_TYPES).nullable(),
  mobility: z.enum(MOBILITY).nullable(),
  avoid: z.array(z.string()),
})

export type TravelPreferences = z.infer<typeof TravelPreferencesSchema>

/**
 * The document's field order, which is also the order a reader should show them
 * in: where the traveller is from, what they will spend, what they enjoy, how
 * they move, and what to avoid.
 *
 * Exported so the approval diff and stage 5's form present one order rather than
 * each inventing its own — and so a field added to the schema and forgotten here
 * is a compile error, not an invisible omission.
 */
export const PREFERENCE_FIELDS = [
  "homeCity",
  "homeAirport",
  "budgetTier",
  "currency",
  "interests",
  "pace",
  "mornings",
  "dietary",
  "accommodationType",
  "mobility",
  "avoid",
] as const satisfies readonly Exclude<
  keyof TravelPreferences,
  "schemaVersion"
>[]

export type PreferenceField = (typeof PREFERENCE_FIELDS)[number]

/** Human-readable labels, so no screen derives one from a camelCase key. */
export const PREFERENCE_LABELS: Record<PreferenceField, string> = {
  homeCity: "Home city",
  homeAirport: "Home airport",
  budgetTier: "Budget",
  currency: "Currency",
  interests: "Interests",
  pace: "Pace",
  mornings: "Mornings",
  dietary: "Dietary",
  accommodationType: "Accommodation",
  mobility: "Mobility",
  avoid: "Avoid",
}

/** Labels for the closed vocabularies, so no control renders `gluten_free`. */
export const PREFERENCE_VALUE_LABELS = {
  budgetTier: { budget: "Budget", mid: "Mid-range", comfort: "Comfort" },
  interests: {
    food: "Food",
    culture: "Culture",
    history: "History",
    nature: "Nature",
    nightlife: "Nightlife",
    art: "Art",
    shopping: "Shopping",
    sport: "Sport",
  },
  pace: { relaxed: "Relaxed", moderate: "Moderate", packed: "Packed" },
  mornings: { early: "Early starts", late: "Late starts" },
  dietary: {
    vegetarian: "Vegetarian",
    vegan: "Vegan",
    halal: "Halal",
    kosher: "Kosher",
    gluten_free: "Gluten free",
    lactose_free: "Lactose free",
    nut_allergy: "Nut allergy",
  },
  accommodationType: {
    hotel: "Hotel",
    apartment: "Apartment",
    hostel: "Hostel",
  },
  mobility: {
    low: "Little walking",
    moderate: "Some walking",
    high: "Lots of walking",
  },
} as const satisfies {
  budgetTier: Record<(typeof BUDGET_TIERS)[number], string>
  interests: Record<(typeof INTERESTS)[number], string>
  pace: Record<(typeof PACES)[number], string>
  mornings: Record<(typeof MORNINGS)[number], string>
  dietary: Record<(typeof DIETARY)[number], string>
  accommodationType: Record<(typeof ACCOMMODATION_TYPES)[number], string>
  mobility: Record<(typeof MOBILITY)[number], string>
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

/** Server caps for the `avoid` list, mirrored so the control can show them. */
export const AVOID_MAX_ENTRIES = 10
export const AVOID_MAX_LENGTH = 40

/**
 * A three-letter code, normalised then checked — the Zod 4 ordering the backend
 * uses and that a freshly written one gets wrong. An empty string is the form's
 * way of spelling "unset" and becomes `null` on the way out.
 */
const optionalThreeLetterCode = (message: string) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => value.length === 0 || /^[A-Z]{3}$/.test(value), message)
    .transform((value) => (value.length === 0 ? null : value))

/** An optional free-text scalar: blank clears it. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${String(max)} characters.`)
    .transform((value) => (value.length === 0 ? null : value))

/**
 * What `PATCH /users/me` accepts, and nothing else.
 *
 * Email is **not** patchable and neither are `emailVerified` or `lastLoginAt` —
 * those are the system's to write. Note the server's DTO here is a plain
 * `z.object` rather than the `strictObject` every other request uses, so an
 * extra key would be silently stripped rather than rejected; the closed schema
 * is on this side.
 *
 * `avatarUrl` cleared is `null`, and `null` is what clears it server-side.
 */
export const UpdateProfileFormSchema = z.object({
  displayName: DisplayNameSchema,
  avatarUrl: z
    .string()
    .trim()
    .max(2048, "Use at most 2048 characters.")
    .refine(
      (value) => value.length === 0 || URL.canParse(value),
      "Enter a full URL, including https://."
    )
    .transform((value) => (value.length === 0 ? null : value)),
})

export type UpdateProfileFormInput = z.input<typeof UpdateProfileFormSchema>
export type UpdateProfileFormValues = z.output<typeof UpdateProfileFormSchema>

/**
 * The preferences form.
 *
 * Every field is present, matching the document, and the shape a *patch* takes
 * is derived from which of them the user touched — not from this schema. Two
 * asymmetries in the server's patch DTO are what make that necessary and are
 * easy to invert:
 *
 * - **Scalars are nullable; lists are not.** A scalar is cleared with `null`, a
 *   list with `[]`, and sending `null` for a list is a 400.
 * - **`schemaVersion` is the server's** and sending it is a 400. It is absent
 *   here on purpose.
 */
export const PreferencesFormSchema = z.object({
  homeCity: optionalText(80),
  homeAirport: optionalThreeLetterCode(
    "Enter a three-letter airport code, like BEG."
  ),
  budgetTier: z.enum(BUDGET_TIERS).nullable(),
  currency: optionalThreeLetterCode(
    "Enter a three-letter currency code, like EUR."
  ),
  interests: z.array(z.enum(INTERESTS)).max(INTERESTS.length),
  pace: z.enum(PACES).nullable(),
  mornings: z.enum(MORNINGS).nullable(),
  dietary: z.array(z.enum(DIETARY)).max(DIETARY.length),
  accommodationType: z.enum(ACCOMMODATION_TYPES).nullable(),
  mobility: z.enum(MOBILITY).nullable(),
  avoid: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(
          AVOID_MAX_LENGTH,
          `Use at most ${String(AVOID_MAX_LENGTH)} characters.`
        )
    )
    .max(
      AVOID_MAX_ENTRIES,
      `Keep this to ${String(AVOID_MAX_ENTRIES)} entries.`
    ),
})

export type PreferencesFormInput = z.input<typeof PreferencesFormSchema>
export type PreferencesFormValues = z.output<typeof PreferencesFormSchema>

/** Whatever subset of the document actually changed. */
export type PreferencesPatch = Partial<PreferencesFormValues>

/**
 * Changing a password.
 *
 * `currentPassword` is length-bounded and **not** held to the 12–128 rule, for
 * the reason the login form is not: the policy may have tightened since this
 * account was created, and rejecting the old password client-side would lock out
 * exactly the person trying to fix it. The backend makes the same distinction
 * (`04-api-contract.md` §3.11).
 */
export const ChangePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: NewPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    message: "The passwords do not match.",
    path: ["confirmPassword"],
  })

export type ChangePasswordFormInput = z.input<typeof ChangePasswordFormSchema>
export type ChangePasswordFormValues = z.output<typeof ChangePasswordFormSchema>
