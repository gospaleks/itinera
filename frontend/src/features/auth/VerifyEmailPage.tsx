import { useEffect, useRef } from "react"
import { Link, useSearchParams } from "react-router"
import { Alert02Icon, CheckmarkCircle02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { appRoutes } from "@/config/appRoutes"
import { AuthLayout } from "@/features/auth/components/AuthLayout"
import { useAuth } from "@/features/auth/hooks/useAuth"
import { useVerifyEmail } from "@/features/auth/hooks/useVerifyEmail"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Spinner } from "@/components/ui/spinner"

/**
 * Where a verification link lands.
 *
 * Public on purpose: the link is opened by whichever browser the mail client
 * hands it to, which may not be the one holding the session. It is therefore
 * outside `GuestRoute` too — a signed-in user following the link must reach the
 * page rather than be redirected away from it.
 */
export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get("token") ?? ""
  const { status } = useAuth()
  const verifyEmail = useVerifyEmail()

  // The token is single-use, so this must fire once per token and not once per
  // effect run — StrictMode double-invokes the effect in development, and the
  // second call would redeem nothing and report INVALID_TOKEN over a success
  // that had just happened.
  const redeemed = useRef<string | null>(null)
  const { mutate } = verifyEmail

  useEffect(() => {
    if (token === "" || redeemed.current === token) return

    redeemed.current = token
    mutate(token)
  }, [token, mutate])

  const homeHref = status === "authenticated" ? appRoutes.chat : appRoutes.login
  const homeLabel = status === "authenticated" ? "Back to chat" : "Sign in"

  if (token === "") {
    return (
      <AuthLayout title="Verify your email">
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={Alert02Icon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>This link is incomplete</EmptyTitle>
            <EmptyDescription>
              It is missing its token. Open the link from the email again, or
              request a new one from your account.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" render={<Link to={homeHref} />}>
              {homeLabel}
            </Button>
          </EmptyContent>
        </Empty>
      </AuthLayout>
    )
  }

  if (verifyEmail.isPending || verifyEmail.isIdle) {
    return (
      <AuthLayout title="Verify your email">
        <div
          className="flex items-center justify-center gap-3 rounded-lg border border-dashed p-12 text-sm text-muted-foreground"
          role="status"
        >
          <Spinner />
          Confirming your address…
        </div>
      </AuthLayout>
    )
  }

  if (verifyEmail.isSuccess) {
    return (
      <AuthLayout title="Verify your email">
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={CheckmarkCircle02Icon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Email confirmed</EmptyTitle>
            <EmptyDescription>
              Thanks — that is everything. Nothing else needs doing.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button render={<Link to={homeHref} />}>{homeLabel}</Button>
          </EmptyContent>
        </Empty>
      </AuthLayout>
    )
  }

  // INVALID_TOKEN covers unknown, expired, wrong-type and already-spent as one
  // code, deliberately — telling them apart would confirm which links had once
  // been valid. So the copy describes the link, not the account, and treats a
  // second click on a link that already worked as unremarkable.
  const isSpentLink = verifyEmail.error?.code === "INVALID_TOKEN"

  return (
    <AuthLayout title="Verify your email">
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HugeiconsIcon icon={Alert02Icon} aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>
            {isSpentLink ? "This link no longer works" : "Could not confirm"}
          </EmptyTitle>
          <EmptyDescription>
            {isSpentLink
              ? "Verification links work once and expire after 24 hours. If your address is already confirmed, there is nothing left to do — otherwise request a new link from your account."
              : verifyEmail.error?.message}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" render={<Link to={homeHref} />}>
            {homeLabel}
          </Button>
        </EmptyContent>
      </Empty>
    </AuthLayout>
  )
}
