import type { ReactNode } from "react"
import type { UseQueryResult } from "@tanstack/react-query"
import { Alert01Icon, RefreshIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import type { ApiError } from "@/lib/errors"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"

/**
 * One place where a query-driven region decides between pending, error, empty
 * and data.
 *
 * Frontend conventions §13.4 deferred this to stage 3 deliberately: stage 2 had
 * two query-driven surfaces, and a wrapper abstracted from two call sites is a
 * guess at what the third will need. Stage 3 has the thread list, the message
 * history and (stage 4) the pending approval, so the shape is now observed
 * rather than predicted.
 *
 * It applies §13.1's rule — **skeleton when the shape of the result is known**,
 * so the caller supplies one rather than getting a spinner it did not ask for —
 * and §13.2's, that a terminal state is an `Empty` with icon media and a next
 * action, never a centred paragraph.
 */

export interface BlockUIProps<TData> {
  query: UseQueryResult<TData, ApiError>
  /** Held while loading. Required: every caller here knows its result's shape. */
  skeleton: ReactNode
  /** Rendered when the query succeeded but `isEmpty` said there is nothing. */
  empty?: ReactNode
  /** Defaults to "an empty array is empty"; anything else must say so. */
  isEmpty?: (data: TData) => boolean
  children: (data: TData) => ReactNode
}

function defaultIsEmpty(data: unknown): boolean {
  return Array.isArray(data) && data.length === 0
}

/**
 * Error copy, branched on `code` rather than on the server's `message`.
 *
 * A 429's message is the throttler library's internal string and is not
 * user-facing copy (conventions §9.7); a `NETWORK` failure needs to say
 * something a user can act on, which "Network Error" does not.
 */
function describe(error: ApiError): { title: string; description: string } {
  switch (error.code) {
    case "NETWORK":
      return {
        title: "Could not reach the server",
        description: "Check your connection and try again.",
      }
    case "TIMEOUT":
      return {
        title: "That took too long",
        description: "The server did not answer in time. Try again.",
      }
    case "RATE_LIMITED":
      return {
        title: "Too many requests",
        description: error.retryAfterSeconds
          ? `Wait ${error.retryAfterSeconds} seconds and try again.`
          : "Wait a moment and try again.",
      }
    case "FORBIDDEN":
      return {
        title: "Not yours to open",
        description: "This belongs to another account.",
      }
    case "NOT_FOUND":
      return {
        title: "Not found",
        description: "It may have been deleted.",
      }
    default:
      return {
        title: "Something went wrong",
        description: error.message,
      }
  }
}

export function BlockUI<TData>({
  query,
  skeleton,
  empty,
  isEmpty = defaultIsEmpty,
  children,
}: BlockUIProps<TData>) {
  if (query.isPending) return <>{skeleton}</>

  if (query.isError) {
    const { title, description } = describe(query.error)

    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HugeiconsIcon icon={Alert01Icon} aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
          >
            <HugeiconsIcon
              icon={RefreshIcon}
              data-icon="inline-start"
              aria-hidden="true"
            />
            Try again
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  if (empty && isEmpty(query.data)) return <>{empty}</>

  return <>{children(query.data)}</>
}
