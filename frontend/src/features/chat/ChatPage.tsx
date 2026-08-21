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
import { Spinner } from "@/components/ui/spinner"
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
        title={waitingForHistory ? <Skeleton className="h-5 w-40" /> : title}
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
        /*
         * A spinner, not a skeleton, and this is the rule rather than a
         * preference (conventions §13.1): a skeleton is for a result whose
         * *shape* is known, and a transcript's is not. Three blocks standing in
         * for a conversation of unknown length claimed a layout that was almost
         * never the one that arrived — one exchange landed under three grey
         * slabs, forty landed under the same three — so the placeholder itself
         * produced the jump it exists to prevent.
         *
         * The title beside it keeps its skeleton: one line of text at a known
         * size is exactly the case a skeleton is for.
         */
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="size-6 text-muted-foreground" />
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
