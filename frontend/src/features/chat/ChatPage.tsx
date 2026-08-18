import { useState } from "react"
import { useParams } from "react-router"
import {
  Delete02Icon,
  MoreHorizontalIcon,
  PencilEdit02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { PageHeader } from "@/components/common/AppShell"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { ChatSession } from "@/features/chat/components/ChatSession"
import { useThreadHistory } from "@/features/chat/hooks/useThreadHistory"
import { DeleteThreadDialog } from "@/features/threads/components/DeleteThreadDialog"
import { RenameThreadDialog } from "@/features/threads/components/RenameThreadDialog"
import { useThreads } from "@/features/threads/hooks/useThreads"

/**
 * The chat screen.
 *
 * It owns the route parameter, the thread's title and its history, and it
 * mounts exactly one `ChatSession` **keyed on the conversation**. That key is
 * the whole thread-switching mechanism: `useChat` discards its messages when
 * its `id` changes, so rather than fight that, the session is remounted and
 * seeded with history that has already been fetched. See `ChatSession` for why
 * the alternative — passing the thread id as `useChat`'s `id` — erases the
 * first reply of every new conversation.
 */
export default function ChatPage() {
  const { threadId } = useParams()
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const history = useThreadHistory(threadId)
  const threads = useThreads()

  const thread = threads.data?.find((candidate) => candidate.id === threadId)
  const title = thread?.title ?? "New conversation"

  // History is awaited before the session mounts, so `initialMessages` is
  // complete at construction. `useChat` reads that option once — a later
  // arrival would be ignored, and seeding it afterwards through `setMessages`
  // would race the first streamed turn.
  //
  // "History" now covers the thread's suspended approval as well, because the
  // same argument applies to it: a transcript rendered before the approval is
  // restored shows a call that was never answered and offers nothing to press.
  // The hook reports one `isPending` for both.
  const waitingForHistory = history.isPending

  return (
    <>
      <PageHeader
        title={
          waitingForHistory ? <Skeleton className="h-5 w-40" /> : title
        }
        actions={
          // A conversation that does not exist yet has nothing to rename or
          // delete — including one whose opening turn was refused, which
          // deliberately produces no thread at all.
          threadId !== undefined && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Conversation actions"
                  />
                }
              >
                <HugeiconsIcon icon={MoreHorizontalIcon} aria-hidden="true" />
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end">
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
          )
        }
      />

      {waitingForHistory ? (
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6">
          <Skeleton className="h-16 w-2/3 self-end" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-20 w-5/6" />
        </div>
      ) : (
        <ChatSession
          // The key, and the reason it is not simply `threadId`: a brand-new
          // conversation has no id, and every one of them must still be a
          // distinct session. "new" is stable for the whole of one, which is
          // what lets the first turn stream without being interrupted by its
          // own thread id arriving.
          key={threadId ?? "new"}
          threadId={threadId}
          initialMessages={history.messages}
          initialHasOlder={history.hasMore}
        />
      )}

      {renaming && threadId !== undefined && (
        <RenameThreadDialog
          threadId={threadId}
          currentTitle={thread?.title ?? null}
          open={renaming}
          onOpenChange={setRenaming}
        />
      )}
      {deleting && threadId !== undefined && (
        <DeleteThreadDialog
          threadId={threadId}
          title={thread?.title ?? null}
          isActive
          open={deleting}
          onOpenChange={setDeleting}
        />
      )}
    </>
  )
}
