import { useEffect, useState } from "react"
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons"

import { IconButton } from "@/components/common/IconButton"
import { toast } from "@/components/ui/toast"

/** How long the button stays in its "done" state before returning to itself. */
const COPIED_FOR_MS = 2000

interface CopyMessageButtonProps {
  /** The text to copy. Never rendered — the button is icon-only. */
  text: string
}

/**
 * Copies one message.
 *
 * ## The confirmation is the button, not a toast
 *
 * A toast for every copy is the wrong instrument twice over: it announces
 * something the user just did deliberately, and in a long conversation it stacks.
 * The icon becoming a tick *where the click happened* is the whole feedback, and
 * it is also legible to a screen reader — `IconButton` makes one `label` both the
 * tooltip and the accessible name (conventions §13.6), so flipping the label
 * flips both and they cannot drift.
 *
 * A **failure** does get a toast, because then nothing happened and the user
 * cannot tell from the button that nothing happened. The reachable cause is a
 * page served over plain HTTP from anything but `localhost`, where
 * `navigator.clipboard` is simply absent — so the property access itself throws,
 * which is why the `try` wraps it rather than only awaiting the promise.
 */
export function CopyMessageButton({ text }: CopyMessageButtonProps) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    // Returning early while `false` is what keeps this out of
    // `react-hooks/set-state-in-effect`: the only `setState` here runs inside a
    // timer, and the effect does nothing at all in the resting state.
    if (!copied) return

    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      toast.add({
        title: "Could not copy",
        description:
          "This browser did not allow clipboard access. Select the text and copy it by hand.",
        type: "error",
      })
    }
  }

  return (
    // `IconButton`'s default `icon-sm` — 32 px with a 16 px glyph — rather than
    // `icon-xs`, which the footer's small type invites. Measured, `icon-xs` is a
    // 12 px glyph in a 24 px target, and this control is *always* visible below
    // the `md` breakpoint, which is exactly where a 24 px target is hardest to
    // hit. It also keeps one icon-button size across the application.
    <IconButton
      icon={copied ? Tick02Icon : Copy01Icon}
      label={copied ? "Copied" : "Copy message"}
      onClick={() => void copy()}
    />
  )
}
