import { Message01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { PageHeader } from "@/components/common/AppShell"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"

/**
 * Placeholder. Stage 3 replaces the body with the streaming conversation:
 * `useChat` over a custom transport, AI-Elements-or-shadcn chat primitives, the
 * composer, and the backwards-paginated history.
 *
 * The route is already `/chat` and `/chat/:threadId`, so the URL shape stage 3
 * needs is settled here rather than by that stage.
 */
export default function ChatPage() {
  return (
    <>
      <PageHeader title="New conversation" />

      <div className="flex flex-1 items-center justify-center p-6">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={Message01Icon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Chat arrives next</EmptyTitle>
            <EmptyDescription>
              The agent, its tools and the approval flow land in stage 3.
              Signing in, the shell around this and the form layer are done.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    </>
  )
}
