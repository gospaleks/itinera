import { Delete02Icon } from "@hugeicons/core-free-icons"

import { ConfirmationDialog } from "@/components/common/ConfirmationDialog"
import { useDeleteThread } from "@/features/threads/hooks/useDeleteThread"

interface DeleteThreadDialogProps {
  threadId: string
  title: string | null
  /** Whether this is the conversation currently open, which decides the redirect. */
  isActive: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Deleting a conversation, over the shared `ConfirmationDialog`.
 *
 * The wrapper supplies the composition and the destructive treatment; what is
 * left here is the copy and the mutation, which is the whole point of it.
 */
export function DeleteThreadDialog({
  threadId,
  title,
  isActive,
  open,
  onOpenChange,
}: DeleteThreadDialogProps) {
  const remove = useDeleteThread()

  return (
    <ConfirmationDialog
      open={open}
      onOpenChange={onOpenChange}
      variant="destructive"
      // The variant's default is a generic warning; the verb's own icon reads
      // better where the action is this specific.
      icon={Delete02Icon}
      title={
        title ? `Delete “${title}”?` : "Delete this conversation?"
      }
      description="The whole transcript goes with it. This cannot be undone."
      confirmLabel="Delete conversation"
      cancelLabel="Keep it"
      isPending={remove.isPending}
      onConfirm={() => {
        // Closed first, deliberately. On the active conversation the mutation
        // navigates away and unmounts this tree, so anything scheduled to run
        // after it would not (conventions §9.8).
        onOpenChange(false)
        remove.mutate({ threadId, isActive })
      }}
    />
  )
}
