import { useState } from "react"
import { Cancel01Icon, MailValidation01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { useAuth } from "@/features/auth/hooks/useAuth"
import { useResendVerification } from "@/features/auth/hooks/useResendVerification"
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"

/**
 * A prompt to confirm the address — and nothing more.
 *
 * Verification is optional by design: registration returns a working session and
 * the account is usable immediately (`docs/04-api-contract.md` §3.2). So this is
 * a banner rather than a wall, and it is dismissible. Dismissal is component
 * state, which means it survives navigation — the shell does not remount — and
 * returns on reload. That is the intended lifetime: the reminder should not be
 * permanent, and it should not be gone forever either.
 */
export function VerifyEmailBanner() {
  const { user } = useAuth()
  const [dismissed, setDismissed] = useState(false)
  const resend = useResendVerification()

  if (user === null || user.emailVerified || dismissed) {
    return null
  }

  const resendLink = () => {
    resend.mutate(undefined, {
      onSuccess: () => {
        toast.add({
          title: "Verification link sent",
          // 204 comes back whether or not anything was sent — an already-verified
          // account is answered identically with nothing issued (§3.8) — so the
          // copy says what we know and not what we hope.
          description: `If ${user.email} still needs confirming, the link is on its way.`,
          type: "success",
        })
      },
      onError: (error) => {
        toast.add({
          title: "Could not send the link",
          description:
            // Three per hour is one of the tightest limits in the API, so a
            // person clicking twice can genuinely reach it.
            error.code === "RATE_LIMITED"
              ? "You have asked for several links recently. Try again in an hour."
              : error.message,
          type: "error",
        })
      },
    })
  }

  return (
    // `shrink-0` because the shell is a bounded-height flex column since stage
    // 3: without it the banner would give up its own height to the chat
    // transcript below rather than the transcript scrolling.
    <Alert className="shrink-0 rounded-none border-x-0 border-t-0">
      <HugeiconsIcon icon={MailValidation01Icon} aria-hidden="true" />
      <AlertTitle>Confirm your email address</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span>
          Everything works without it. Confirming {user.email} lets us reach you
          about your account.
        </span>

        <Button
          variant="outline"
          size="sm"
          onClick={resendLink}
          disabled={resend.isPending}
        >
          {resend.isPending && <Spinner data-icon="inline-start" />}
          Send the link again
        </Button>
      </AlertDescription>

      {/* `AlertAction` is the component's own top-right slot: it is positioned
          absolutely and `Alert` reserves `pr-18` for it whenever one is present.
          Putting the dismiss button inside the description instead left it
          floating after the text rather than pinned to the corner, and the
          reserved padding went unused. The resend button stays in the
          description, where it reads as part of the sentence it belongs to. */}
      <AlertAction>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Dismiss"
          onClick={() => setDismissed(true)}
        >
          <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
        </Button>
      </AlertAction>
    </Alert>
  )
}
