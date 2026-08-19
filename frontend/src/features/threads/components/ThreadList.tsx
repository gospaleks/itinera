import { useParams } from "react-router"

import { BlockUI } from "@/components/common/BlockUI"
import {
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from "@/components/ui/sidebar"
import { useThreads } from "@/features/threads/hooks/useThreads"
import { ThreadRow } from "@/features/threads/components/ThreadRow"

/** Held while the list loads. The shape is known, so it is a skeleton (§13.1). */
function ThreadListSkeleton() {
  return (
    <SidebarMenu>
      {[0, 1, 2, 3].map((row) => (
        <SidebarMenuItem key={row}>
          <SidebarMenuSkeleton />
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  )
}

/**
 * The sidebar's conversation list.
 *
 * The empty state is deliberately a plain line rather than the `Empty`
 * composition §13.2 mandates: `Empty` is a *screen* — icon media, title,
 * description, an action — and the sidebar column is roughly 200 px wide with
 * the action it would offer ("New chat") already sitting directly above it.
 * §13.2's reasoning is that an empty region must not read as a gap; here the
 * labelled group and the button above it already carry that.
 */
export function ThreadList() {
  const { threadId } = useParams()
  const threads = useThreads()

  return (
    <BlockUI
      query={threads}
      skeleton={<ThreadListSkeleton />}
      empty={
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          Your conversations will appear here.
        </p>
      }
    >
      {(data) => (
        <SidebarMenu>
          {data.map((thread) => (
            <ThreadRow
              key={thread.id}
              thread={thread}
              isActive={thread.id === threadId}
            />
          ))}
        </SidebarMenu>
      )}
    </BlockUI>
  )
}
