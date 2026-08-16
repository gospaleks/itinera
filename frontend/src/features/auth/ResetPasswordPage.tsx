import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Link, useSearchParams } from "react-router"
import { CheckmarkCircle02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { z } from "zod"

import { appRoutes } from "@/config/appRoutes"
import {
  ResetPasswordFormSchema,
  type ResetPasswordFormValues,
} from "@/features/auth/api/schemas"
import { AuthLayout } from "@/features/auth/components/AuthLayout"
import { useResetPassword } from "@/features/auth/hooks/useResetPassword"
import { applyServerErrors } from "@/components/forms/serverErrors"
import PasswordInputField from "@/components/forms/fields/PasswordInputField"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { FieldError, FieldGroup } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"

type ResetPasswordFormInput = z.input<typeof ResetPasswordFormSchema>

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get("token") ?? ""
  const resetPassword = useResetPassword()

  const form = useForm<
    ResetPasswordFormInput,
    unknown,
    ResetPasswordFormValues
  >({
    resolver: zodResolver(ResetPasswordFormSchema),
    defaultValues: { newPassword: "", confirmPassword: "" },
  })

  const onSubmit = (values: ResetPasswordFormValues) => {
    resetPassword.mutate(
      { token, newPassword: values.newPassword },
      {
        onError: (error) => {
          if (error.code === "INVALID_TOKEN") {
            form.setError("root", {
              message:
                "This link has expired or has already been used. Request a new one.",
            })
            return
          }

          if (!applyServerErrors(form.setError, error, ["newPassword"])) {
            form.setError("root", { message: error.message })
          }
        },
      }
    )
  }

  if (resetPassword.isSuccess) {
    return (
      <AuthLayout title="Password updated">
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={CheckmarkCircle02Icon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>You are all set</EmptyTitle>
            {/* Every session was revoked in the same transaction that wrote the
                new password, and the route hands back no tokens — a reset link
                cannot become a signed-in session. So signing in again is the
                honest next step, not an inconvenience to apologise for. */}
            <EmptyDescription>
              Signing in again will finish up. Every other device has been
              signed out.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>

        <Button render={<Link to={appRoutes.login} />}>Sign in</Button>
      </AuthLayout>
    )
  }

  // A link with no token cannot be completed, and the form would submit into a
  // guaranteed 400. Say so before the user types a password twice.
  if (token === "") {
    return (
      <AuthLayout title="Reset your password">
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>This link is incomplete</EmptyTitle>
            <EmptyDescription>
              It is missing its token. Open the link from the email again, or
              request a new one.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>

        <Button
          variant="outline"
          render={<Link to={appRoutes.forgotPassword} />}
        >
          Request a new link
        </Button>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Set a new password"
      description="Choose something you have not used here before."
      footer={
        <Button variant="link" size="sm" render={<Link to={appRoutes.login} />}>
          Back to sign in
        </Button>
      }
    >
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FieldGroup>
          <PasswordInputField
            control={form.control}
            name="newPassword"
            label="New password"
            description="At least 12 characters."
            autoComplete="new-password"
            autoFocus
            disabled={resetPassword.isPending}
          />

          <PasswordInputField
            control={form.control}
            name="confirmPassword"
            label="Confirm new password"
            autoComplete="new-password"
            disabled={resetPassword.isPending}
          />

          {Boolean(form.formState.errors.root) && (
            <FieldError errors={[form.formState.errors.root]} />
          )}

          <Button type="submit" disabled={resetPassword.isPending}>
            {resetPassword.isPending && <Spinner data-icon="inline-start" />}
            Update password
          </Button>
        </FieldGroup>
      </form>
    </AuthLayout>
  )
}
