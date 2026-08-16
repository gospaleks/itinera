import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Link } from "react-router"
import type { z } from "zod"

import { appRoutes } from "@/config/appRoutes"
import {
  RegisterFormSchema,
  type RegisterFormValues,
} from "@/features/auth/api/schemas"
import { AuthLayout } from "@/features/auth/components/AuthLayout"
import { useRegister } from "@/features/auth/hooks/useRegister"
import { applyServerErrors } from "@/components/forms/serverErrors"
import InputField from "@/components/forms/fields/InputField"
import PasswordInputField from "@/components/forms/fields/PasswordInputField"
import { Button } from "@/components/ui/button"
import { FieldError, FieldGroup } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"

type RegisterFormInput = z.input<typeof RegisterFormSchema>

export default function RegisterPage() {
  const register = useRegister()

  const form = useForm<RegisterFormInput, unknown, RegisterFormValues>({
    resolver: zodResolver(RegisterFormSchema),
    defaultValues: {
      displayName: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  })

  const onSubmit = (values: RegisterFormValues) => {
    // Registration already returns a session, so there is no "now sign in" step
    // and no `onSuccess` to write: setting the token makes `GuestRoute` redirect
    // and unmount this page, which skips any `mutate()` callback
    // (`mutationObserver.js:77`). The address is confirmed later from a link;
    // the shell's banner carries that and blocks nothing.
    register.mutate(values, {
      onError: (error) => {
        if (error.code === "EMAIL_ALREADY_REGISTERED") {
          form.setError("email", {
            message: "That email already has an account.",
          })
          return
        }

        if (
          !applyServerErrors(form.setError, error, [
            "displayName",
            "email",
            "password",
          ])
        ) {
          form.setError("root", {
            message:
              error.code === "RATE_LIMITED"
                ? "Too many sign-up attempts. Try again later."
                : error.message,
          })
        }
      },
    })
  }

  return (
    <AuthLayout
      title="Create an account"
      description="You can start planning straight away."
      footer={
        <>
          Already have an account?
          <Button
            variant="link"
            size="sm"
            render={<Link to={appRoutes.login} />}
          >
            Sign in
          </Button>
        </>
      }
    >
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FieldGroup>
          <InputField
            control={form.control}
            name="displayName"
            label="Name"
            autoComplete="name"
            autoFocus
            disabled={register.isPending}
          />

          <InputField
            control={form.control}
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            disabled={register.isPending}
          />

          <PasswordInputField
            control={form.control}
            name="password"
            label="Password"
            description="At least 12 characters. Length matters more than symbols."
            autoComplete="new-password"
            disabled={register.isPending}
          />

          <PasswordInputField
            control={form.control}
            name="confirmPassword"
            label="Confirm password"
            autoComplete="new-password"
            disabled={register.isPending}
          />

          {Boolean(form.formState.errors.root) && (
            <FieldError errors={[form.formState.errors.root]} />
          )}

          <Button type="submit" disabled={register.isPending}>
            {register.isPending && <Spinner data-icon="inline-start" />}
            Create account
          </Button>
        </FieldGroup>
      </form>
    </AuthLayout>
  )
}
