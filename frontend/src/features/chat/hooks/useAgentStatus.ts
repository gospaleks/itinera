import { useQuery } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import type { AgentCapabilities } from "@/features/chat/api/schemas"
import { AgentStatusSchema } from "@/features/chat/api/schemas"

/**
 * What this deployment of the API can do.
 *
 * ## Why it lives in `features/chat/`
 *
 * `/agent/*` is chat's surface, and a read-only query hook is a feature's
 * public surface by convention (§3) — so the sidebar and, later,
 * `features/bookings/` may import this without either owning it. A
 * `features/agent/` folder for one hook would be a folder for its own sake.
 *
 * ## Why the default is "on"
 *
 * `capabilities` is undefined while the query is in flight and after a failure,
 * and the two callers below have to decide something in the meantime. They
 * default to **present**, which is the choice that degrades better: a nav entry
 * that appears and then leads to an empty screen is a smaller failure than a
 * feature that silently never appears because a status call was slow. The one
 * place that must not guess is anything destructive, and nothing here is.
 */
export function useAgentStatus() {
  return useQuery({
    queryKey: apiRoutes.agent.status(),
    select: (data: unknown) => AgentStatusSchema.parse(data),
    // Read from configuration on the server, so it cannot change while that
    // process lives. A background refetch would spend a request to learn
    // nothing; a value that *did* change would mean the API restarted under the
    // tab, and a reload is the honest response to that rather than a swap of
    // the navigation under the user's cursor.
    staleTime: Infinity,
  })
}

/**
 * The capabilities alone, with the loading default applied.
 *
 * Separate from the query so a component that only wants to know whether to
 * render something does not have to think about `isPending` — see the note
 * above on why the default is optimistic.
 */
export function useAgentCapabilities(): AgentCapabilities {
  const { data } = useAgentStatus()

  return data?.capabilities ?? { maps: true, supply: true }
}
