import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"
import { HugeiconsIcon } from "@hugeicons/react"
import { Loading03Icon } from "@hugeicons/core-free-icons"

// LOCAL EDIT — do not lose this on `npx shadcn@latest add spinner --overwrite`.
//
// The registry ships this typed as `React.ComponentProps<"svg">`, which is right
// for the lucide variant and wrong for the hugeicons one: SVG's `strokeWidth` is
// `string | number`, `HugeiconsIcon`'s is `number`, and the trailing `{...props}`
// spread therefore widens the explicit `strokeWidth={2}` back to `string | number`
// and fails to compile. Typing the props as the component's own props is the
// narrowest fix and keeps every other prop pass-through intact.
function Spinner({
  className,
  ...props
}: Omit<ComponentProps<typeof HugeiconsIcon>, "icon">) {
  return (
    <HugeiconsIcon
      icon={Loading03Icon}
      strokeWidth={2}
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
