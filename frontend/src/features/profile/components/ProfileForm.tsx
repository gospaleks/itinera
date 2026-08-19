import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { FieldDescription, FieldGroup } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import InputField from "@/components/forms/fields/InputField"
import { applyServerErrors } from "@/components/forms/serverErrors"
import type { User } from "@/features/auth/api/schemas"
import {
  UpdateProfileFormSchema,
  type UpdateProfileFormInput,
  type UpdateProfileFormValues,
} from "@/features/profile/api/schemas"
import { useUpdateProfile } from "@/features/profile/hooks/useUpdateProfile"

/**
 * Name and avatar — the two things about an account that are the account
 * holder's to change.
 *
 * The email address is shown and not editable: changing one is out of scope for
 * this phase, and rendering a disabled input would imply it is merely
 * unavailable rather than absent. Its verification state sits beside it; the
 * action to fix it lives in the banner above every page, so it is not repeated
 * here.
 */
export function ProfileForm({ user }: { user: User }) {
  const update = useUpdateProfile()

  const defaults: UpdateProfileFormInput = {
    displayName: user.displayName,
    avatarUrl: user.avatarUrl ?? "",
  }

  const form = useForm<
    UpdateProfileFormInput,
    unknown,
    UpdateProfileFormValues
  >({
    resolver: zodResolver(UpdateProfileFormSchema),
    defaultValues: defaults,
  })

  return (
    <form
      onSubmit={form.handleSubmit((values) => {
        const dirty = form.formState.dirtyFields
        const patch: Partial<UpdateProfileFormValues> = {}
        if (dirty.displayName === true) patch.displayName = values.displayName
        if (dirty.avatarUrl === true) patch.avatarUrl = values.avatarUrl

        update.mutate(patch, {
          // Scoped to a caller that stays mounted, so a `mutate()` callback is
          // the right place (conventions §9.8).
          onSuccess: (saved) => {
            form.reset({
              displayName: saved.displayName,
              avatarUrl: saved.avatarUrl ?? "",
            })
          },
          onError: (error) => {
            applyServerErrors(form.setError, error, [
              "displayName",
              "avatarUrl",
            ])
          },
        })
      })}
      noValidate
    >
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>
            How you appear in Itinera. Only you can see this page.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <FieldGroup>
            <InputField
              control={form.control}
              name="displayName"
              label="Display name"
              maxLength={64}
            />

            <InputField
              control={form.control}
              name="avatarUrl"
              label="Avatar URL"
              type="url"
              placeholder="https://…"
              description="Leave it empty to remove the picture."
            />

            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Email</span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">
                  {user.email}
                </span>
                <Badge variant={user.emailVerified ? "secondary" : "outline"}>
                  {user.emailVerified ? "Verified" : "Not verified"}
                </Badge>
              </div>
              <FieldDescription>
                Your email address cannot be changed here.
              </FieldDescription>
            </div>
          </FieldGroup>
        </CardContent>

        <CardFooter>
          <Button
            type="submit"
            disabled={update.isPending || !form.formState.isDirty}
          >
            {update.isPending && <Spinner data-icon="inline-start" />}
            Save profile
          </Button>
        </CardFooter>
      </Card>
    </form>
  )
}
