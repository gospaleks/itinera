import { cn } from "@/lib/utils"
import markUrl from "@/assets/itinera-mark.png"

/**
 * The application wordmark, and the single place it is allowed to be rendered.
 *
 * Every place a mark belongs renders this component, so the identity has one
 * edit site. Keep it that way: a second inline "Itinera" in the tree is what
 * turns a one-file change into a hunt.
 *
 * ## The lockup
 *
 * The mark is supplied as artwork; the word is set in the application's own
 * type. That split is deliberate. A wordmark drawn into the image would be a
 * second typeface in a product that has two, and it would go soft the moment it
 * were scaled — while type set in Inter stays the product's voice and inherits
 * `text-foreground`, so it flips with the theme for free.
 *
 * The mark itself carries the only gradient in the application, and the only
 * violet: everything else is drawn from the zinc-and-blue token set. That is not
 * an inconsistency to be reconciled by adding a violet token — it is the brand
 * appearing exactly where a brand belongs and nowhere else. Boldness is spent
 * here so the interface around it can stay quiet.
 *
 * ## Why the artwork is trimmed
 *
 * The delivered PNGs are square with roughly 12–18% padding, which is right for
 * a favicon and wrong here: at 20 px the padding is most of the mark. The
 * committed asset is cropped to its own alpha bounds (972 × 860 of a 1254 square,
 * so 1.13:1) and downscaled to 192 px wide — comfortably past 3× at every size
 * below. Spacing is then this component's decision rather than the export's.
 *
 * ## The two sizes
 *
 * The mark is 1.25× the type size in the sidebar and 1.33× on the auth screens,
 * which is the opposite of the usual rule that a mark grows *less* than its
 * wordmark. It is deliberate and specific to this artwork: the silhouette is a
 * narrow pin, so at a given box height it reads optically smaller than a round
 * or square glyph would, and the extra sixth is what makes the two sit level.
 *
 * ## Accessibility
 *
 * The image is decorative — `alt=""`, `aria-hidden` — because the word beside it
 * is real text and is the accessible name. **That stays true in the collapsed
 * sidebar**, where the word is visually gone: it collapses with `sr-only`, not
 * `hidden`, so it is still what names the link. See the comment on the span.
 *
 * A rendering that removes the word from the accessibility tree as well would
 * have to supply its own label. There is none, and adding one should be
 * deliberate rather than a side effect of hiding something.
 */
export function Brand({
  size = "default",
  className,
}: {
  size?: "default" | "lg"
  className?: string
}) {
  const lg = size === "lg"

  return (
    <span
      data-slot="brand"
      className={cn(
        "inline-flex items-center",
        lg ? "gap-3" : "gap-2",
        className
      )}
    >
      <img
        src={markUrl}
        alt=""
        aria-hidden="true"
        // Intrinsic dimensions so the box is reserved before the file lands and
        // the wordmark does not jump sideways on first paint.
        width={192}
        height={170}
        // `draggable` off because the mark sits inside a link in the sidebar,
        // where a drag starts an image drag instead of following the link.
        draggable={false}
        className={cn("w-auto select-none", lg ? "h-8" : "h-5")}
      />

      {/* `sr-only`, not `hidden`, inside a collapsed sidebar. The rail is 48 px
          and has no room for the word, but the link it sits in is the "home"
          link and must keep an accessible name — `display: none` would take the
          word out of the accessibility tree along with the layout. `sr-only` is
          absolutely positioned, so it also contributes no flex gap and the mark
          centres on its own.

          The class is inert everywhere else: `group-data-[collapsible=icon]`
          only matches inside the sidebar's own `group` wrapper, so the auth
          screens are untouched by it. */}
      <span
        className={cn(
          "font-heading font-semibold tracking-tight text-foreground",
          "group-data-[collapsible=icon]:sr-only",
          lg ? "text-2xl" : "text-base"
        )}
      >
        Itinera
      </span>
    </span>
  )
}
