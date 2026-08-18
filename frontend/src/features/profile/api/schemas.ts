import { z } from "zod"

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
