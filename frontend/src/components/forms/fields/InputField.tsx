import type { InputHTMLAttributes } from "react"

import { Input } from "@/components/ui/input"

import { FormBase, type FormControlFunc } from "@/components/forms/FormBase"

type InputFieldProps = InputHTMLAttributes<HTMLInputElement>

const InputField: FormControlFunc<InputFieldProps> = ({
  control,
  name,
  label,
  description,
  ...inputProps
}) => {
  return (
    <FormBase
      control={control}
      name={name}
      label={label}
      description={description}
    >
      {(field) => <Input {...field} {...inputProps} />}
    </FormBase>
  )
}

export default InputField
