import { isRouteErrorResponse, useRouteError } from "react-router"
import { Alert02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { ApiError } from "@/lib/errors"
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
 * The last stop for anything a route throws, including a failed lazy chunk.
 *
 * `ApiError` is handled by name because it is the only failure with a message
 * worth showing: `toApiError` has already turned a network drop, a timeout and a
 * server envelope into one sentence a person can act on, and `requestId` names
 * the backend log line for the same request — which is the difference between a
 * bug report that can be traced and one that cannot.
 *
 * Everything else is a programming error, and its message is for the console.
 * Reloading is offered rather than a retry: an error that reached here escaped
 * every boundary below it, so the state that produced it is not one to resume.
 */
export function RootErrorBoundary() {
  const error = useRouteError()

  const description = (() => {
    if (error instanceof ApiError) return error.message

    if (isRouteErrorResponse(error)) {
      return `The server answered ${error.status} ${error.statusText}.`
    }

    return "Something went wrong while loading this page."
  })()

  const requestId = error instanceof ApiError ? error.requestId : undefined

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HugeiconsIcon icon={Alert02Icon} aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>This page did not load</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => window.location.reload()}>Reload</Button>

          {Boolean(requestId) && (
            <p className="font-mono text-xs text-muted-foreground">
              Request {requestId}
            </p>
          )}
        </EmptyContent>
      </Empty>
    </div>
  )
}
