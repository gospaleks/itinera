import { useState, type InputHTMLAttributes } from "react"
import { ViewIcon, ViewOffSlashIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"

import { FormBase, type FormControlFunc } from "@/components/forms/FormBase"

type PasswordInputFieldProps = InputHTMLAttributes<HTMLInputElement>

const PasswordInputField: FormControlFunc<PasswordInputFieldProps> = ({
  control,
  name,
  label,
  description,
  ...inputProps
}) => {
  const [showPassword, setShowPassword] = useState(false)

  return (
    <FormBase
      control={control}
      name={name}
      label={label}
      description={description}
    >
      {(field) => (
        <InputGroup>
          {/* No aria-label here. FormBase already renders a FieldLabel bound to
              this input by id, and an aria-label would override it — leaving a
              screen reader announcing "Password" on every password-shaped field
              instead of "Current password" or "Confirm new password". */}
          <InputGroupInput
            {...field}
            placeholder="••••••••••••"
            {...inputProps}
            type={showPassword ? "text" : "password"}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              disabled={inputProps.disabled}
              onClick={() => setShowPassword((visible) => !visible)}
            >
              <HugeiconsIcon
                icon={showPassword ? ViewOffSlashIcon : ViewIcon}
                aria-hidden="true"
              />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      )}
    </FormBase>
  )
}

export default PasswordInputField
