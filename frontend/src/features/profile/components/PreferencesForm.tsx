import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { FieldGroup } from "@/components/ui/field"
import { SelectItem } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import InputField from "@/components/forms/fields/InputField"
import SelectField from "@/components/forms/fields/SelectField"
import TagsField from "@/components/forms/fields/TagsField"
import ToggleGroupField from "@/components/forms/fields/ToggleGroupField"
import { applyServerErrors } from "@/components/forms/serverErrors"
import {
  ACCOMMODATION_TYPES,
  AVOID_MAX_ENTRIES,
  AVOID_MAX_LENGTH,
  BUDGET_TIERS,
  DIETARY,
  INTERESTS,
  MOBILITY,
  MORNINGS,
  PACES,
  PREFERENCE_FIELDS,
  PREFERENCE_LABELS,
  PREFERENCE_VALUE_LABELS,
  PreferencesFormSchema,
  type PreferencesFormInput,
  type PreferencesFormValues,
  type PreferencesPatch,
  type TravelPreferences,
} from "@/features/profile/api/schemas"
import { useUpdatePreferences } from "@/features/profile/hooks/useUpdatePreferences"

/**
 * The travel profile the agent reads before every turn.
 *
 * ## One form, eleven fields, one save
 *
 * The document is dense — every field is always present, an unset scalar is
 * `null` and an unset list `[]` — so the whole thing renders from one response
 * with nothing conditional. What is *sent* is only the subset the user touched,
 * because the endpoint merges and the agent writes this same document through
 * its own approval-gated tool; a full replace would undo a change the user
 * approved in chat and never saw here.
 *
 * The fields appear in `PREFERENCE_FIELDS` order, which is the document's
 * canonical order and is compile-checked against the schema. A blank scalar
 * becomes `null`, which is how the API spells "cleared"; an empty list stays
 * `[]`, because sending `null` for a list is a 400.
 */
export function PreferencesForm({
  preferences,
}: {
  preferences: TravelPreferences
}) {
  const update = useUpdatePreferences()

  const defaults = toDefaults(preferences)

  const form = useForm<PreferencesFormInput, unknown, PreferencesFormValues>({
    resolver: zodResolver(PreferencesFormSchema),
    defaultValues: defaults,
  })

  return (
    <form
      onSubmit={form.handleSubmit((values) => {
        const dirty = form.formState.dirtyFields
        const patch: PreferencesPatch = {}

        for (const field of PREFERENCE_FIELDS) {
          // A list's dirty state is an array of per-entry flags, so "touched at
          // all" is `Array.isArray(flag) ? flag.length > 0 : flag === true` —
          // except that RHF also reports a shortened array as dirty by length,
          // which `Boolean` covers for both shapes.
          const flag = dirty[field]
          const changed = Array.isArray(flag) ? flag.length > 0 : flag === true

          if (changed) {
            Object.assign(patch, { [field]: values[field] })
          }
        }

        update.mutate(patch, {
          onSuccess: (saved) => form.reset(toDefaults(saved)),
          onError: (error) => {
            applyServerErrors(form.setError, error, [...PREFERENCE_FIELDS])
          },
        })
      })}
      noValidate
    >
      <Card>
        <CardHeader>
          <CardTitle>Travel preferences</CardTitle>
          <CardDescription>
            Itinera plans against these from your next message. Leave anything
            blank to let it decide.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <FieldGroup>
            <InputField
              control={form.control}
              name="homeCity"
              label={PREFERENCE_LABELS.homeCity}
              maxLength={80}
              description="Where trips usually start from."
            />

            <InputField
              control={form.control}
              name="homeAirport"
              label={PREFERENCE_LABELS.homeAirport}
              maxLength={3}
              placeholder="BEG"
              className="uppercase"
            />

            <SelectField
              control={form.control}
              name="budgetTier"
              label={PREFERENCE_LABELS.budgetTier}
              placeholder="No preference"
              renderValue={(value) =>
                value
                  ? PREFERENCE_VALUE_LABELS.budgetTier[
                      value as keyof typeof PREFERENCE_VALUE_LABELS.budgetTier
                    ]
                  : null
              }
            >
              {BUDGET_TIERS.map((tier) => (
                <SelectItem key={tier} value={tier}>
                  {PREFERENCE_VALUE_LABELS.budgetTier[tier]}
                </SelectItem>
              ))}
            </SelectField>

            <InputField
              control={form.control}
              name="currency"
              label={PREFERENCE_LABELS.currency}
              maxLength={3}
              placeholder="EUR"
              className="uppercase"
              description="What prices should be quoted in."
            />

            <ToggleGroupField
              control={form.control}
              name="interests"
              label={PREFERENCE_LABELS.interests}
              options={INTERESTS}
              renderOption={(value) => PREFERENCE_VALUE_LABELS.interests[value]}
            />

            <SelectField
              control={form.control}
              name="pace"
              label={PREFERENCE_LABELS.pace}
              placeholder="No preference"
              renderValue={(value) =>
                value
                  ? PREFERENCE_VALUE_LABELS.pace[
                      value as keyof typeof PREFERENCE_VALUE_LABELS.pace
                    ]
                  : null
              }
            >
              {PACES.map((pace) => (
                <SelectItem key={pace} value={pace}>
                  {PREFERENCE_VALUE_LABELS.pace[pace]}
                </SelectItem>
              ))}
            </SelectField>

            <SelectField
              control={form.control}
              name="mornings"
              label={PREFERENCE_LABELS.mornings}
              placeholder="No preference"
              renderValue={(value) =>
                value
                  ? PREFERENCE_VALUE_LABELS.mornings[
                      value as keyof typeof PREFERENCE_VALUE_LABELS.mornings
                    ]
                  : null
              }
            >
              {MORNINGS.map((option) => (
                <SelectItem key={option} value={option}>
                  {PREFERENCE_VALUE_LABELS.mornings[option]}
                </SelectItem>
              ))}
            </SelectField>

            <ToggleGroupField
              control={form.control}
              name="dietary"
              label={PREFERENCE_LABELS.dietary}
              options={DIETARY}
              renderOption={(value) => PREFERENCE_VALUE_LABELS.dietary[value]}
            />

            <SelectField
              control={form.control}
              name="accommodationType"
              label={PREFERENCE_LABELS.accommodationType}
              placeholder="No preference"
              renderValue={(value) =>
                value
                  ? PREFERENCE_VALUE_LABELS.accommodationType[
                      value as keyof typeof PREFERENCE_VALUE_LABELS.accommodationType
                    ]
                  : null
              }
            >
              {ACCOMMODATION_TYPES.map((option) => (
                <SelectItem key={option} value={option}>
                  {PREFERENCE_VALUE_LABELS.accommodationType[option]}
                </SelectItem>
              ))}
            </SelectField>

            <SelectField
              control={form.control}
              name="mobility"
              label={PREFERENCE_LABELS.mobility}
              placeholder="No preference"
              renderValue={(value) =>
                value
                  ? PREFERENCE_VALUE_LABELS.mobility[
                      value as keyof typeof PREFERENCE_VALUE_LABELS.mobility
                    ]
                  : null
              }
            >
              {MOBILITY.map((option) => (
                <SelectItem key={option} value={option}>
                  {PREFERENCE_VALUE_LABELS.mobility[option]}
                </SelectItem>
              ))}
            </SelectField>

            <TagsField
              control={form.control}
              name="avoid"
              label={PREFERENCE_LABELS.avoid}
              placeholder="Add something to avoid"
              maxLength={AVOID_MAX_LENGTH}
              maxEntries={AVOID_MAX_ENTRIES}
              description="Press Enter after each one."
            />
          </FieldGroup>
        </CardContent>

        <CardFooter>
          <Button
            type="submit"
            disabled={update.isPending || !form.formState.isDirty}
          >
            {update.isPending && <Spinner data-icon="inline-start" />}
            Save preferences
          </Button>
        </CardFooter>
      </Card>
    </form>
  )
}

/**
 * The document as the form holds it.
 *
 * A scalar's `null` becomes `""`, because an input's empty state is a string and
 * the schema turns it back into `null` on the way out. Lists pass through
 * unchanged — they are already `[]` when unset.
 */
function toDefaults(preferences: TravelPreferences): PreferencesFormInput {
  return {
    homeCity: preferences.homeCity ?? "",
    homeAirport: preferences.homeAirport ?? "",
    budgetTier: preferences.budgetTier,
    currency: preferences.currency ?? "",
    interests: preferences.interests,
    pace: preferences.pace,
    mornings: preferences.mornings,
    dietary: preferences.dietary,
    accommodationType: preferences.accommodationType,
    mobility: preferences.mobility,
    avoid: preferences.avoid,
  }
}
