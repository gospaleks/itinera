import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Link } from "react-router"
import { MailValidation01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { z } from "zod"

import { appRoutes } from "@/config/appRoutes"
import {
  ForgotPasswordFormSchema,
  type ForgotPasswordFormValues,
} from "@/features/auth/api/schemas"
import { AuthLayout } from "@/features/auth/components/AuthLayout"
import { useForgotPassword } from "@/features/auth/hooks/useForgotPassword"
import InputField from "@/components/forms/fields/InputField"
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

type ForgotPasswordFormInput = z.input<typeof ForgotPasswordFormSchema>

export default function ForgotPasswordPage() {
  const forgotPassword = useForgotPassword()

  const form = useForm<
    ForgotPasswordFormInput,
    unknown,
    ForgotPasswordFormValues
  >({
    resolver: zodResolver(ForgotPasswordFormSchema),
    defaultValues: { email: "" },
  })

  const onSubmit = (values: ForgotPasswordFormValues) => {
    forgotPassword.mutate(values, {
      onError: (error) => {
        form.setError("root", {
          message:
            error.code === "RATE_LIMITED"
              ? "Too many requests for this address. Try again later."
              : error.message,
        })
      },
    })
  }

  // The confirmation is deliberately identical for an address with an account
  // and one without. The endpoint answers 204 either way and goes to real
  // lengths to keep the two indistinguishable — equal work in both branches,
  // mail dispatched without awaiting delivery, the rate limit keyed on the
  // submitted address. Saying "no account with that email" here would hand back
  // the enumeration oracle all of that exists to close.
  if (forgotPassword.isSuccess) {
    return (
      <AuthLayout title="Check your email">
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={MailValidation01Icon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Reset link sent</EmptyTitle>
            <EmptyDescription>
              If that address has an account, a reset link is on its way. It
              expires in 30 minutes and works once.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>

        <Button
          variant="link"
          size="sm"
          className="text-muted-foreground"
          render={<Link to={appRoutes.login} />}
        >
          Back to sign in
        </Button>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Reset your password"
      description="Enter your email and we will send you a link."
      footer={
        <Button variant="link" size="sm" render={<Link to={appRoutes.login} />}>
          Back to sign in
        </Button>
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
            disabled={forgotPassword.isPending}
          />

          {Boolean(form.formState.errors.root) && (
            <FieldError errors={[form.formState.errors.root]} />
          )}

          <Button type="submit" disabled={forgotPassword.isPending}>
            {forgotPassword.isPending && <Spinner data-icon="inline-start" />}
            Send reset link
          </Button>
        </FieldGroup>
      </form>
    </AuthLayout>
  )
}
