import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"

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
import { SelectItem } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import InputField from "@/components/forms/fields/InputField"
import SelectField from "@/components/forms/fields/SelectField"
import { applyServerErrors } from "@/components/forms/serverErrors"
import {
  TRIP_STATUSES,
  TRIP_STATUS_LABELS,
  UpdateTripFormSchema,
  type Trip,
  type UpdateTripFormInput,
  type UpdateTripFormValues,
  type UpdateTripPatch,
} from "@/features/trips/api/schemas"
import { useUpdateTrip } from "@/features/trips/hooks/useUpdateTrip"

/**
 * Renaming a trip and moving it between statuses — a Zod schema, a `useForm`,
 * and two D8 fields (conventions §10). No inline `Controller`.
 *
 * **Only what changed is sent.** The form renders both fields but the patch is
 * built from `dirtyFields`, because the endpoint merges and an empty body is a
 * 400 rather than a no-op. Submit stays disabled while nothing is dirty, which
 * is what makes that 400 unreachable instead of merely unlikely.
 *
 * The itinerary is deliberately absent — see `UpdateTripFormSchema`.
 */
interface EditTripDialogProps {
  trip: Trip
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function EditTripDialog({
  trip,
  open,
  onOpenChange,
}: EditTripDialogProps) {
  const update = useUpdateTrip(trip.id)

  const defaults: UpdateTripFormInput = {
    title: trip.title,
    status: trip.status,
  }

  const form = useForm<UpdateTripFormInput, unknown, UpdateTripFormValues>({
    resolver: zodResolver(UpdateTripFormSchema),
    defaultValues: defaults,
  })

  const isDirty = form.formState.isDirty

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Reset on close rather than on open: an abandoned edit should not leave
        // its half-typed title behind for the next time it opens.
        if (!next) form.reset(defaults)
        onOpenChange(next)
      }}
    >
      <DialogContent>
        <form
          onSubmit={form.handleSubmit((values) => {
            const dirty = form.formState.dirtyFields
            const patch: UpdateTripPatch = {}
            if (dirty.title === true) patch.title = values.title
            if (dirty.status === true) patch.status = values.status

            update.mutate(patch, {
              onSuccess: () => onOpenChange(false),
              onError: (error) => {
                // Scoped to a caller that stays mounted, so a `mutate()`
                // callback is the right place for it (conventions §9.8).
                if (
                  !applyServerErrors(form.setError, error, ["title", "status"])
                ) {
                  form.setError("root", { message: error.message })
                }
              },
            })
          })}
          noValidate
        >
          <DialogHeader>
            <DialogTitle>Edit trip</DialogTitle>
            <DialogDescription>
              The name and the status are yours to change. The plan itself
              changes only when you approve a change Itinera proposes.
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

            <SelectField
              control={form.control}
              name="status"
              label="Status"
              renderValue={(value) =>
                TRIP_STATUS_LABELS[value as keyof typeof TRIP_STATUS_LABELS]
              }
            >
              {TRIP_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {TRIP_STATUS_LABELS[status]}
                </SelectItem>
              ))}
            </SelectField>

            {Boolean(form.formState.errors.root) && (
              <p className="text-sm text-destructive">
                {form.formState.errors.root?.message}
              </p>
            )}
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={update.isPending || !isDirty}>
              {update.isPending && <Spinner data-icon="inline-start" />}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
