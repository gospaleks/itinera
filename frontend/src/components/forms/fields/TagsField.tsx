import { useState, type KeyboardEvent } from "react"
import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { FieldPath, FieldValues } from "react-hook-form"

import { Badge } from "@/components/ui/badge"
import { InputGroup, InputGroupInput } from "@/components/ui/input-group"

import { FormBase, type FormControlProps } from "@/components/forms/FormBase"

type TagsFieldExtraProps = {
  placeholder?: string
  /** Mirrors the server's per-entry cap so the input stops before a 400 does. */
  maxLength?: number
  /** Mirrors the server's list cap. */
  maxEntries?: number
  disabled?: boolean
}

/**
 * A free-text list, entered as chips.
 *
 * ## Why this exists rather than a combobox
 *
 * Plan 04 anticipated one multi-select field for all three list-valued
 * preferences. `interests` and `dietary` pick from closed vocabularies and are
 * served by `ToggleGroupField`; `avoid` has **no vocabulary** — it is whatever
 * this traveller does not want — and Base UI's Combobox documents in as many
 * words that it "does not allow free-form text input", pointing at Autocomplete,
 * which the shadcn registry does not carry. So the phase's one anticipated field
 * addition turned out to be two, for two genuinely different kinds of value.
 *
 * ## The limits are shown, not discovered
 *
 * `maxLength` is on the input and the input disables itself once the list is
 * full, with a count beside it. The Zod schema still enforces both, because the
 * server does — but a limit a control enforces is better than a limit a
 * validation message explains after the fact.
 *
 * **The value is always an array**, and empty means cleared (`[]`), never
 * `null`, exactly as in `ToggleGroupField`.
 */
function TagsField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
>({
  placeholder,
  maxLength,
  maxEntries,
  disabled,
  ...props
}: FormControlProps<TFieldValues, TName, TTransformedValues> &
  TagsFieldExtraProps) {
  const [draft, setDraft] = useState("")

  return (
    <FormBase {...props}>
      {({ value, onChange, onBlur, name, id, "aria-invalid": ariaInvalid }) => {
        const tags = (value ?? []) as string[]
        const isFull = maxEntries !== undefined && tags.length >= maxEntries

        const add = () => {
          const next = draft.trim()
          // Blanks and duplicates are dropped in silence: neither is a mistake
          // worth an error message, and both are obvious from the chips.
          if (next.length === 0 || tags.includes(next) || isFull) return

          onChange([...tags, next])
          setDraft("")
        }

        const removeAt = (index: number) => {
          onChange(tags.filter((_, position) => position !== index))
        }

        const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === "Enter") {
            // Otherwise Enter submits the form the field is sitting in.
            event.preventDefault()
            add()
            return
          }

          if (
            event.key === "Backspace" &&
            draft.length === 0 &&
            tags.length > 0
          ) {
            removeAt(tags.length - 1)
          }
        }

        return (
          <div className="flex flex-col gap-2">
            {tags.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {tags.map((tag, index) => (
                  <li key={tag}>
                    <Badge variant="secondary">
                      {tag}
                      <button
                        type="button"
                        aria-label={`Remove ${tag}`}
                        disabled={disabled}
                        onClick={() => removeAt(index)}
                        className="-me-1 rounded-full p-0.5 outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <HugeiconsIcon
                          icon={Cancel01Icon}
                          className="size-3"
                          aria-hidden="true"
                        />
                      </button>
                    </Badge>
                  </li>
                ))}
              </ul>
            )}

            <InputGroup>
              <InputGroupInput
                id={id}
                name={name}
                value={draft}
                placeholder={isFull ? undefined : placeholder}
                maxLength={maxLength}
                disabled={disabled || isFull}
                aria-invalid={ariaInvalid}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onKeyDown}
                // Committing on blur too, so a typed-but-unconfirmed entry is
                // not silently lost when the user tabs away to Save.
                onBlur={() => {
                  add()
                  onBlur()
                }}
              />
            </InputGroup>

            {maxEntries !== undefined && (
              <p className="text-xs text-muted-foreground">
                {tags.length} of {maxEntries}
                {isFull && " — remove one to add another"}
              </p>
            )}
          </div>
        )
      }}
    </FormBase>
  )
}

export default TagsField
