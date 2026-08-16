import type { FieldValues, Path, UseFormSetError } from "react-hook-form"

import type { ApiError } from "@/lib/errors"

/**
 * Puts a server's per-field validation messages onto the form that produced them.
 *
 * The backend answers `VALIDATION_FAILED` with `details: { field, message }[]`
 * (`backend/src/common/exceptions/error-codes.ts:36-45`), and that is the only
 * code that carries them. Without this the client would either drop those
 * messages entirely or show them as one opaque banner — for errors the server
 * has already attributed to a specific input.
 *
 * Client-side Zod validation covers the same ground for most fields, so in
 * practice this catches what only the server can know: an email already
 * registered, a password the policy rejects for a reason the client cannot see.
 *
 * ## Why it returns a boolean
 *
 * A field the form does not have must not be swallowed. `details` can name a
 * field this particular form never rendered (a schema changed, or the endpoint
 * validates something the UI composes elsewhere), and silently discarding it
 * leaves the user with a rejected submit and no message at all. The return value
 * says whether *anything* was placed, so the caller can fall back to a form-level
 * error or a toast:
 *
 * ```ts
 * onError: (error) => {
 *   if (!applyServerErrors(form.setError, error, ["email", "password"])) {
 *     form.setError("root", { message: error.message })
 *   }
 * }
 * ```
 */
export function applyServerErrors<TFieldValues extends FieldValues>(
  setError: UseFormSetError<TFieldValues>,
  error: ApiError,
  fields: readonly Path<TFieldValues>[]
): boolean {
  if (error.code !== "VALIDATION_FAILED" || !error.details?.length) {
    return false
  }

  // The allowlist is passed in rather than inferred, because `setError` accepts
  // any string at runtime and would happily register an error under a key no
  // input is bound to — an error that then exists, blocks nothing, and is
  // visible nowhere.
  const known = new Set<string>(fields)
  let applied = false

  for (const detail of error.details) {
    if (!known.has(detail.field)) continue

    setError(detail.field as Path<TFieldValues>, {
      type: "server",
      message: detail.message,
    })
    applied = true
  }

  return applied
}
