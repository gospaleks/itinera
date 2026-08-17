import type { ReactNode } from "react"
import { Alert02Icon, HelpCircleIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Spinner } from "@/components/ui/spinner"

/**
 * The one way this application asks "are you sure?".
 *
 * `AlertDialog` rather than `Dialog`, always: the distinction the two draw is
 * exactly this one — an alert dialog does not dismiss on an outside click or on
 * Escape-by-accident, because the answer must be deliberate. A confirmation
 * built from `Dialog` looks identical and is dismissible, which is the wrong
 * behaviour for anything worth confirming.
 *
 * ## Why a wrapper, with one call site today
 *
 * Frontend conventions §13.4 argues the opposite for `BlockUI` — that a wrapper
 * abstracted from two call sites is a guess. The difference here is that the
 * *shape* is not being guessed at: a confirmation is a fixed composition of
 * eight registry parts, and the only things that vary between instances are
 * copy, an icon, and which button variant the confirming action wears. Without
 * the wrapper each site repeats ~40 lines whose only interesting content is
 * four strings, and the accessible wiring — the media slot, the cancel that
 * actually closes, the pending state on the action — is re-decided every time.
 *
 * Known consumers: deleting a conversation (stage 3), deleting a trip
 * (stage 5).
 *
 * ## The variants
 *
 * `destructive` is not a colour. It marks an action that **cannot be undone**,
 * and it changes three things together — the default icon, the action button's
 * variant, and the default confirm label's register ("Delete", not "OK"). If an
 * action is merely significant rather than irreversible, it is `default`; using
 * the destructive variant for emphasis is how a UI teaches people to click
 * through red buttons.
 */

export type ConfirmationVariant = "default" | "destructive"

export interface ConfirmationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  variant?: ConfirmationVariant
  title: ReactNode
  /**
   * What actually happens, in the user's terms. Optional in the type and
   * required in practice for anything destructive — an "are you sure?" that
   * does not say what is lost is not a confirmation.
   */
  description?: ReactNode
  /** Overrides the variant's default. Pass a specific verb's icon where one reads better. */
  icon?: IconSvgElement
  /** Set `false` to drop the media slot entirely; the layout adapts. */
  showIcon?: boolean
  confirmLabel?: ReactNode
  cancelLabel?: ReactNode
  /** Disables the action and shows a spinner. The dialog does not close itself. */
  isPending?: boolean
  onConfirm: () => void
}

const VARIANT_ICON: Record<ConfirmationVariant, IconSvgElement> = {
  default: HelpCircleIcon,
  destructive: Alert02Icon,
}

const VARIANT_CONFIRM_LABEL: Record<ConfirmationVariant, string> = {
  default: "Confirm",
  destructive: "Delete",
}

export function ConfirmationDialog({
  open,
  onOpenChange,
  variant = "default",
  title,
  description,
  icon,
  showIcon = true,
  confirmLabel,
  cancelLabel = "Cancel",
  isPending = false,
  onConfirm,
}: ConfirmationDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          {showIcon && (
            <AlertDialogMedia>
              <HugeiconsIcon
                icon={icon ?? VARIANT_ICON[variant]}
                aria-hidden="true"
              />
            </AlertDialogMedia>
          )}
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {Boolean(description) && (
            <AlertDialogDescription>{description}</AlertDialogDescription>
          )}
        </AlertDialogHeader>

        <AlertDialogFooter>
          {/* `AlertDialogCancel` is the primitive's own `Close`, so it closes
              without the caller wiring `onOpenChange(false)` — one less thing
              each call site can get wrong. */}
          <AlertDialogCancel disabled={isPending}>
            {cancelLabel}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={variant === "destructive" ? "destructive" : "default"}
            disabled={isPending}
            onClick={onConfirm}
          >
            {/* No `isLoading` prop on Button in this generation — a pending
                action composes Spinner + disabled (conventions §13.1). */}
            {isPending && <Spinner data-icon="inline-start" />}
            {confirmLabel ?? VARIANT_CONFIRM_LABEL[variant]}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
