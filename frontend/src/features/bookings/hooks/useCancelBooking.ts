import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { toast } from "@/components/ui/toast"

/**
 * Cancels a booking. **Not a deletion** — the row stays and reads `cancelled`.
 *
 * ## Why the toast lives in the hook
 *
 * `useDeleteTrip`'s reason, and it applies wherever a mutation's caller can
 * unmount: React Query runs `mutate(vars, { onSuccess })` only while the
 * observer still has listeners (`mutationObserver.js:77`). Cancelling from a row
 * that then re-sorts into another group is exactly that shape, and the failure
 * is silent — the mutation succeeds and the confirmation never appears, which is
 * how the logout-all toast went missing (conventions §9.8).
 *
 * ## Why it invalidates rather than removing
 *
 * The opposite of `useDeleteTrip`, and the difference is the point. A deleted
 * trip is gone, so refetching it would answer 404; a cancelled booking is still
 * there with a new status, and the list must show it saying so. A traveller's
 * record of what happened is not quietly rewritten.
 *
 * The copy follows: **"Booking cancelled"**, never "deleted". An action keeps its
 * name through the flow, and claiming a removal that did not happen would make
 * the row that is still on screen look like a bug.
 */
export function useCancelBooking() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (bookingId: string) => {
      await api.delete(toPath(apiRoutes.bookings.detail(bookingId)))
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: apiRoutes.bookings.all() })

      toast.add({ title: "Booking cancelled", type: "success" })
    },
    onError: (error) => {
      toast.add({
        title: "Could not cancel this booking",
        description:
          // `code`, never the server's `message`: a 429's message is the
          // throttler's internal string and is not user-facing copy (§9.7).
          // The backend tells 403 and 404 apart deliberately and the difference
          // survives here — one means somebody else's, the other already gone.
          error.code === "NOT_FOUND"
            ? "It is no longer there."
            : error.code === "RATE_LIMITED"
              ? "Too many requests. Try again in a moment."
              : error.message,
        type: "error",
      })
    },
  })
}
