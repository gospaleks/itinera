import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import type { z } from "zod"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { FieldGroup } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import InputField from "@/components/forms/fields/InputField"
import { RenameThreadFormSchema } from "@/features/chat/api/schemas"
import { useRenameThread } from "@/features/threads/hooks/useRenameThread"

interface RenameThreadDialogProps {
  threadId: string
  currentTitle: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Renaming a conversation — a Zod schema, a `useForm`, and one D8 field
 * (conventions §10). No inline `Controller`.
 */
export function RenameThreadDialog({
  threadId,
  currentTitle,
  open,
  onOpenChange,
}: RenameThreadDialogProps) {
  const rename = useRenameThread(threadId)

  const form = useForm<
    z.input<typeof RenameThreadFormSchema>,
    unknown,
    z.output<typeof RenameThreadFormSchema>
  >({
    resolver: zodResolver(RenameThreadFormSchema),
    defaultValues: { title: currentTitle ?? "" },
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Reset on close rather than on open: an aborted rename should not
        // leave its half-typed title in the field the next time it opens.
        if (!next) form.reset({ title: currentTitle ?? "" })
        onOpenChange(next)
      }}
    >
      <DialogContent>
        <form
          onSubmit={form.handleSubmit((values) => {
            rename.mutate(values, { onSuccess: () => onOpenChange(false) })
          })}
          noValidate
        >
          <DialogHeader>
            <DialogTitle>Rename conversation</DialogTitle>
            <DialogDescription>
              {/* Not a caveat — a contract. Titles are generated only while a
                  conversation has none, so naming it here is permanent
                  (CLAUDE.md §4.5.25). Saying it after the fact would read as a
                  bug. */}
              Naming a conversation yourself stops Itinera from naming it later.
            </DialogDescription>
          </DialogHeader>

          <FieldGroup className="py-4">
            <InputField
              control={form.control}
              name="title"
              label="Name"
              autoFocus
              maxLength={120}
            />
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={rename.isPending}>
              {rename.isPending && <Spinner data-icon="inline-start" />}
              Save name
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
