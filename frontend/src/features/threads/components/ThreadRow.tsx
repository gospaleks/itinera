import { useState } from "react"
import { NavLink } from "react-router"
import {
  Delete02Icon,
  MoreHorizontalIcon,
  PencilEdit02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { appRoutes } from "@/config/appRoutes"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import type { Thread } from "@/features/chat/api/schemas"
import { DeleteThreadDialog } from "@/features/threads/components/DeleteThreadDialog"
import { RenameThreadDialog } from "@/features/threads/components/RenameThreadDialog"

interface ThreadRowProps {
  thread: Thread
  isActive: boolean
}

/**
 * One conversation in the sidebar, with its `⋯` menu.
 *
 * A `title` of `null` is not missing data — it is "not named yet". The backend
 * maps Mastra's empty-string title to null precisely so a client can tell the
 * two apart, and the name arrives a second or two after the first turn, when
 * the auto-title lands.
 */
export function ThreadRow({ thread, isActive }: ThreadRowProps) {
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={<NavLink to={appRoutes.thread(thread.id)} />}
        isActive={isActive}
        title={thread.title ?? "New conversation"}
      >
        <span className="truncate">
          {thread.title ?? (
            <span className="text-muted-foreground">New conversation</span>
          )}
        </span>
      </SidebarMenuButton>

      <DropdownMenu>
        {/* `render` rather than `asChild` — this is the Base UI generation
            (conventions §2.1). `showOnHover` keeps the row quiet until it is
            hovered or focused, and the trigger stays keyboard-reachable. */}
        <DropdownMenuTrigger
          render={
            <SidebarMenuAction showOnHover aria-label="Conversation actions" />
          }
        >
          <HugeiconsIcon icon={MoreHorizontalIcon} aria-hidden="true" />
        </DropdownMenuTrigger>

        <DropdownMenuContent side="right" align="start">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setRenaming(true)}>
              <HugeiconsIcon icon={PencilEdit02Icon} aria-hidden="true" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setDeleting(true)}
            >
              <HugeiconsIcon icon={Delete02Icon} aria-hidden="true" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Mounted only while open, so each dialog's form starts from the current
          title rather than from whatever it held the first time it rendered. */}
      {renaming && (
        <RenameThreadDialog
          threadId={thread.id}
          currentTitle={thread.title}
          open={renaming}
          onOpenChange={setRenaming}
        />
      )}
      {deleting && (
        <DeleteThreadDialog
          threadId={thread.id}
          title={thread.title}
          isActive={isActive}
          open={deleting}
          onOpenChange={setDeleting}
        />
      )}
    </SidebarMenuItem>
  )
}
