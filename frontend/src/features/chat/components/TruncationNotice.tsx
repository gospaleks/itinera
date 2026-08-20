import { AlertCircleIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

/**
 * Marks an answer the provider stopped before it was finished.
 *
 * ## Why this needs saying at all
 *
 * A cut-short turn is **indistinguishable from a complete one on the wire**:
 * the same `finish-step`, the same `finish`, and text that simply stops. The
 * user is left deciding whether the assistant is done, thinking, or broken —
 * and of those three the true answer, that something upstream ended it, is the
 * only one they cannot reach on their own. Before the backend started emitting
 * this part the same condition killed the whole stream mid-sentence with no
 * error at all (CLAUDE.md §4.8.101).
 *
 * ## Why it is a note and not an error
 *
 * Nothing failed. The request succeeded, the answer above is real and is worth
 * reading, and the model may well have said most of what it had to say. An
 * `Alert` in the default variant rather than `destructive` is the honest weight
 * — a red box would tell the user to worry about a turn that mostly worked.
 *
 * ## The one thing it cannot do
 *
 * Survive a reload. The part is injected at the HTTP edge, downstream of
 * everything Mastra persists, so the truncated *text* comes back on a history
 * read and this notice does not. Same limit as `RefusalNotice`, for the same
 * structural reason, and it is recorded here rather than left to be rediscovered.
 */
export function TruncationNotice() {
  return (
    <Alert>
      <HugeiconsIcon icon={AlertCircleIcon} aria-hidden="true" />
      <AlertTitle>The answer stopped early</AlertTitle>
      <AlertDescription>
        The assistant stopped before finishing this reply — that came from the
        model, not from something you did. Ask it to continue and it will pick
        up where it left off.
      </AlertDescription>
    </Alert>
  )
}
