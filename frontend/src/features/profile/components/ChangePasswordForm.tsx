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
import { Spinner } from "@/components/ui/spinner"
import PasswordInputField from "@/components/forms/fields/PasswordInputField"
import { applyServerErrors } from "@/components/forms/serverErrors"
import {
  ChangePasswordFormSchema,
  type ChangePasswordFormInput,
  type ChangePasswordFormValues,
} from "@/features/profile/api/schemas"
import { useChangePassword } from "@/features/profile/hooks/useChangePassword"

/**
 * Changing the password — three D8 password fields over one Zod schema.
 *
 * The wrong-current-password case is put on its own field rather than in a
 * toast: it is the one failure here the user can fix in place, and the server
 * reports it as `INVALID_CREDENTIALS` (401) rather than a validation error, so
 * nothing else would surface it on the field.
 */
export function ChangePasswordForm() {
  const change = useChangePassword()

  const defaults: ChangePasswordFormInput = {
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  }

  const form = useForm<
    ChangePasswordFormInput,
    unknown,
    ChangePasswordFormValues
  >({
    resolver: zodResolver(ChangePasswordFormSchema),
    defaultValues: defaults,
  })

  return (
    <form
      onSubmit={form.handleSubmit((values) => {
        change.mutate(values, {
          onSuccess: () => form.reset(defaults),
          onError: (error) => {
            if (error.code === "INVALID_CREDENTIALS") {
              form.setError("currentPassword", {
                message: "That is not your current password.",
              })
              return
            }

            applyServerErrors(form.setError, error, [
              "currentPassword",
              "newPassword",
            ])
          },
        })
      })}
      noValidate
    >
      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>
            Changing it signs out every other device. This one stays signed in.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <FieldGroup>
            <PasswordInputField
              control={form.control}
              name="currentPassword"
              label="Current password"
              autoComplete="current-password"
            />

            <PasswordInputField
              control={form.control}
              name="newPassword"
              label="New password"
              autoComplete="new-password"
              description="At least 12 characters."
            />

            <PasswordInputField
              control={form.control}
              name="confirmPassword"
              label="Confirm new password"
              autoComplete="new-password"
            />
          </FieldGroup>
        </CardContent>

        <CardFooter>
          <Button type="submit" disabled={change.isPending}>
            {change.isPending && <Spinner data-icon="inline-start" />}
            Change password
          </Button>
        </CardFooter>
      </Card>
    </form>
  )
}
