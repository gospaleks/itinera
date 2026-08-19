import type { ReactNode } from "react"
import type { FieldPath, FieldValues } from "react-hook-form"

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

import { FormBase, type FormControlProps } from "@/components/forms/FormBase"

type ToggleGroupFieldExtraProps<TValue extends string> = {
  options: readonly TValue[]
  /** Turns an enum member into something a person reads. */
  renderOption: (value: TValue) => ReactNode
  disabled?: boolean
}

/**
 * A closed vocabulary, multi-select, with every option visible at once.
 *
 * The shadcn forms rule puts small option sets on `ToggleGroup` rather than in a
 * popover, and these are small: eight interests, seven dietary needs. A combobox
 * would hide seven of eight choices behind a click for a list that fits on one
 * line — and, since Base UI's Combobox deliberately refuses free-form input, it
 * could not have served the third multi-value preference anyway (see
 * `TagsField`).
 *
 * **The value is always an array.** An empty selection is `[]`, never `null` —
 * that is the preferences document's contract, where a list is cleared with `[]`
 * and sending `null` is a 400. Deciding it here is what stops every caller
 * deciding it again.
 */
function ToggleGroupField<
  TValue extends string = string,
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
>({
  options,
  renderOption,
  disabled,
  ...props
}: FormControlProps<TFieldValues, TName, TTransformedValues> &
  ToggleGroupFieldExtraProps<TValue>) {
  return (
    <FormBase {...props}>
      {({ value, onChange, onBlur, id, "aria-invalid": ariaInvalid }) => (
        <ToggleGroup
          id={id}
          multiple
          variant="outline"
          size="sm"
          value={(value ?? []) as string[]}
          onValueChange={(next) => onChange(next)}
          onBlur={onBlur}
          disabled={disabled}
          aria-invalid={ariaInvalid}
          className="flex-wrap"
        >
          {options.map((option) => (
            <ToggleGroupItem key={option} value={option}>
              {renderOption(option)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
    </FormBase>
  )
}

export default ToggleGroupField
