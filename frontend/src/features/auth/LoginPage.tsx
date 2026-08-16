import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Link } from "react-router"
import type { z } from "zod"

import { appRoutes } from "@/config/appRoutes"
import {
  LoginFormSchema,
  type LoginFormValues,
} from "@/features/auth/api/schemas"
import { AuthLayout } from "@/features/auth/components/AuthLayout"
import { useLogin } from "@/features/auth/hooks/useLogin"
import { applyServerErrors } from "@/components/forms/serverErrors"
import InputField from "@/components/forms/fields/InputField"
import PasswordInputField from "@/components/forms/fields/PasswordInputField"
import { Button } from "@/components/ui/button"
import { FieldError, FieldGroup } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"

/**
 * The form's input and output types differ because `EmailSchema` normalises, so
 * `useForm` takes all three generics. Getting this wrong types `handleSubmit`'s
 * argument as the raw input and the mismatch only shows up where the value is
 * used.
 */
type LoginFormInput = z.input<typeof LoginFormSchema>

export default function LoginPage() {
  const login = useLogin()

  const form = useForm<LoginFormInput, unknown, LoginFormValues>({
    resolver: zodResolver(LoginFormSchema),
    defaultValues: { email: "", password: "" },
  })

  const onSubmit = (values: LoginFormValues) => {
    // No `onSuccess` here, deliberately. Signing in sets the token, which flips
    // `AuthProvider` and makes `GuestRoute` redirect — unmounting this page in
    // the same pass, at which point React Query stops running the callbacks
    // passed to `mutate()` (`mutationObserver.js:77`). A `navigate()` written
    // here would be dead code that reads as the thing performing the redirect.
    // `GuestRoute` owns the destination, including `state.from`.
    login.mutate(values, {
      onError: (error) => {
        if (!applyServerErrors(form.setError, error, ["email", "password"])) {
          form.setError("root", {
            message:
              // The server answers one indistinguishable code for a wrong email
              // and a wrong password, deliberately, so the copy must not imply
              // it knows which. Anything else is our own failure to describe.
              error.code === "INVALID_CREDENTIALS"
                ? "That email and password do not match an account."
                : error.code === "RATE_LIMITED"
                  ? "Too many attempts. Wait a minute and try again."
                  : error.message,
          })
        }
      },
    })
  }

  return (
    <AuthLayout
      title="Sign in"
      description="Pick up your planning where you left it."
      footer={
        <>
          New here?
          <Button
            variant="link"
            size="sm"
            render={<Link to={appRoutes.register} />}
          >
            Create an account
          </Button>
        </>
      }
    >
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FieldGroup>
          <InputField
            control={form.control}
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            autoFocus
            disabled={login.isPending}
          />

          <div className="flex flex-col gap-1">
            <PasswordInputField
              control={form.control}
              name="password"
              label="Password"
              autoComplete="current-password"
              disabled={login.isPending}
            />

            {/* Directly under the field it belongs to and flush right, which is
                where a password-recovery link is looked for — the person who
                needs it has just failed to remember what goes in the box above. */}
            <Button
              variant="link"
              size="xs"
              className="self-end text-muted-foreground"
              render={<Link to={appRoutes.forgotPassword} />}
            >
              Forgot your password?
            </Button>
          </div>

          {Boolean(form.formState.errors.root) && (
            <FieldError errors={[form.formState.errors.root]} />
          )}

          <Button type="submit" disabled={login.isPending}>
            {login.isPending && <Spinner data-icon="inline-start" />}
            Sign in
          </Button>
        </FieldGroup>
      </form>
    </AuthLayout>
  )
}
