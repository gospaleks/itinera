import type { ComponentProps } from "react"
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react"

import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

/**
 * An icon-only button that says what it does.
 *
 * An icon without a label is a guess, and the guess is worse the less common the
 * action is — a pencil is read as "edit" by nearly everyone, "expand to full
 * screen" by rather fewer. So one `label` does both jobs here: it is the
 * tooltip, and it is the button's accessible name. They cannot drift apart,
 * which is the failure this wrapper actually exists to prevent — an
 * `aria-label` that no longer matches the tooltip beside it is a bug nobody
 * sees.
 *
 * ## Why a wrapper
 *
 * Conventions §13.4's rule is that a wrapper abstracted from one call site is a
 * guess. This has three from the day it is written — edit and delete a trip, and
 * the map's full-screen toggle — and the composition it replaces is five
 * elements deep, with `render` rather than children on the trigger, which is the
 * part every new site would get wrong first.
 *
 * `TooltipProvider` is **not** included: `AppShell` already installs one for the
 * whole authenticated tree, and a second provider would restart the shared open
 * delay so the first tooltip of a group behaved differently from its neighbours.
 *
 * ## One place it degrades, deliberately
 *
 * A tooltip is portalled to `document.body`. Inside a `requestFullscreen()`
 * element the browser paints only that element's subtree, so the tooltip on a
 * control *inside* something full-screen does not appear — the `aria-label`
 * still does. Accepted rather than worked around: the only such control is the
 * one that leaves full screen, and its meaning is never less obvious than the
 * moment right after it was pressed.
 */
interface IconButtonProps extends Omit<
  ComponentProps<typeof Button>,
  "children" | "aria-label"
> {
  icon: IconSvgElement
  /** The action, in the user's words. Becomes the tooltip and the accessible name. */
  label: string
  side?: ComponentProps<typeof TooltipContent>["side"]
}

export function IconButton({
  icon,
  label,
  side = "bottom",
  variant = "ghost",
  size = "icon-sm",
  ...props
}: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant={variant} size={size} aria-label={label} {...props}>
            <HugeiconsIcon icon={icon} aria-hidden="true" />
          </Button>
        }
      />
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}
