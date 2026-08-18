import { useQuery } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { TravelPreferencesSchema } from "@/features/profile/api/schemas"

/**
 * The traveller's saved preferences, as the agent sees them.
 *
 * Read by two features, which is why it is here rather than inside `chat/`: this
 * feature owns the document, and `ApprovalCard` needs it to show what a proposed
 * change would *replace*. A patch on its own is not something a person can
 * decide about — "budget → mid" only means something beside the "comfort" it
 * overwrites.
 *
 * Cross-feature import is permitted for exactly this shape: a feature's
 * `api/schemas.ts` and its read-only query hooks are its public surface, while
 * its components and mutations are not (conventions §3).
 *
 * A failure here is not worth surfacing. The card falls back to showing the
 * proposal alone, which is what stage 3 already did — strictly less helpful, not
 * broken — so a preferences read that fails must never block an approval the
 * user can still answer.
 */
export function usePreferences({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: apiRoutes.users.preferences(),
    // Callers that only *might* need the document pass `false` rather than
    // calling the hook conditionally, which the rules of hooks forbid. An
    // approval for `save_trip` shows no preferences, so it fetches none.
    enabled,
    select: (data: unknown) => TravelPreferencesSchema.parse(data),
  })
}
