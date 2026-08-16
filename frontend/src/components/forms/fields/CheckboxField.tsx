import type { FieldPath, FieldValues } from "react-hook-form"

import { Checkbox } from "@/components/ui/checkbox"

import { FormBase, type FormControlProps } from "@/components/forms/FormBase"

type CheckboxFieldExtraProps = {
  disabled?: boolean
}

/** Boolean field rendered as a checkbox with the label beside the control. */
function CheckboxField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
>({
  disabled,
  ...props
}: FormControlProps<TFieldValues, TName, TTransformedValues> &
  CheckboxFieldExtraProps) {
  return (
    <FormBase controlFirst horizontal {...props}>
      {({ value, onChange, onBlur, name, id, "aria-invalid": ariaInvalid }) => (
        <Checkbox
          id={id}
          name={name}
          disabled={disabled}
          checked={Boolean(value)}
          onCheckedChange={onChange}
          onBlur={onBlur}
          aria-invalid={ariaInvalid}
        />
      )}
    </FormBase>
  )
}

export default CheckboxField
