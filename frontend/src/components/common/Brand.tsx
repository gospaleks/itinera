import { cn } from "@/lib/utils"

/**
 * The application wordmark, and the single place it is allowed to be rendered.
 *
 * There is no logo asset yet. Rather than scattering the literal string
 * "Itinera" across the sidebar, the auth screens and the document title, every
 * one of those places renders this component — so dropping in a real mark later
 * is an edit to this file and nothing else. Keep it that way: a second inline
 * "Itinera" somewhere in the tree is what turns a one-file change into a hunt.
 *
 * `size` exists because the mark appears at two scales — the sidebar header and
 * the centred auth cards — and both should move together when the mark changes.
 */
export function Brand({
  size = "default",
  className,
}: {
  size?: "default" | "lg"
  className?: string
}) {
  return (
    <span
      data-slot="brand"
      className={cn(
        "font-heading font-semibold tracking-tight text-foreground",
        size === "lg" ? "text-2xl" : "text-base",
        className
      )}
    >
      {/* Replace this span with the logo asset; keep the element and its data-slot. */}
      Itinera
    </span>
  )
}
