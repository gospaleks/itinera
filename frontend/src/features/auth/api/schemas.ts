import { z } from "zod"

/**
 * The auth wire shapes, and the form shapes that feed them.
 *
 * Plan 04 D5: types are hand-written Zod per feature, and responses are *parsed*
 * where the value is high — an auth payload is as high as it gets, since the user
 * object it carries decides what the whole shell renders. The bounds below mirror
 * `backend/src/modules/auth/dto/` field for field; where they disagree with the
 * server the client is wrong, not the server.
 */

/**
 * Mirrors the backend's `EmailSchema`, including the order of operations.
 *
 * `.trim().toLowerCase().pipe(z.email())` rather than `z.email().trim()` — Zod 4
 * runs a format check before transforms appended after it, so the intuitive
 * spelling *rejects* `"  User@Example.com  "` instead of normalising it. The
 * backend hit this first and documented it; repeating the mistake here would show
 * up as a validation error on an address the server would have accepted.
 */
const EmailSchema = z.string().trim().toLowerCase().pipe(z.email())

/**
 * Mirrors `PasswordSchema`: length only, no composition rules.
 *
 * Exported because the change-password form on `/profile` sets a password too,
 * and a second copy of "12 to 128" would be two features holding two ideas of
 * one rule. A feature's `api/schemas.ts` is its public surface (conventions §3),
 * so importing it across the boundary is the conformant way to share it.
 */
export const NewPasswordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128, "Use at most 128 characters.")

/** Exported for the same reason: `/profile` edits the display name. */
export const DisplayNameSchema = z
  .string()
  .trim()
  .min(2, "Use at least 2 characters.")
  .max(64, "Use at most 64 characters.")

/** The emailed links carry these; a blank one is the user's, not the server's. */
const SingleUseTokenSchema = z.string().min(1)

// ---------------------------------------------------------------------------
// Wire shapes
// ---------------------------------------------------------------------------

/**
 * One user shape for the whole API — `register`, `login`, `GET /users/me` and
 * `PATCH /users/me` all answer with exactly this
 * (`backend/src/modules/users/dto/user.dto.ts`).
 *
 * `emailVerified` is read from here and from nowhere else: it is deliberately
 * **not** in the access token, so it can never go stale there (CLAUDE.md
 * §4.2.13). Every screen that cares — the banner, the user menu badge — reads
 * this query.
 */
export const UserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  emailVerified: z.boolean(),
  createdAt: z.iso.datetime(),
  lastLoginAt: z.iso.datetime().nullable(),
})

export type User = z.infer<typeof UserSchema>

/** What register and login answer with. The refresh token is a cookie and appears in neither. */
export const AuthSessionSchema = z.object({
  accessToken: z.string().min(1),
  expiresIn: z.number().int(),
  user: UserSchema,
})

export type AuthSession = z.infer<typeof AuthSessionSchema>

/** `POST /auth/verify-email` answers this narrow shape, never the user (§3.7). */
export const VerifyEmailResponseSchema = z.object({
  emailVerified: z.boolean(),
})

// ---------------------------------------------------------------------------
// Form shapes
// ---------------------------------------------------------------------------
//
// These are the schemas `zodResolver` runs. Several carry transforms, which makes
// a form's input type differ from its output type — hence the
// `useForm<z.input<S>, unknown, z.output<S>>` spelling at every call site.

export const LoginFormSchema = z.object({
  email: EmailSchema,
  // Not `NewPasswordSchema`. The rule may have tightened since this account was
  // created, and holding an existing password to the current policy would lock
  // out exactly the person who most needs to sign in and change it — the same
  // reasoning the backend applies to `currentPassword` (§3.11).
  password: z.string().min(1, "Enter your password."),
})

export type LoginFormInput = z.input<typeof LoginFormSchema>
export type LoginFormValues = z.output<typeof LoginFormSchema>

export const RegisterFormSchema = z
  .object({
    displayName: DisplayNameSchema,
    email: EmailSchema,
    password: NewPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "The passwords do not match.",
    path: ["confirmPassword"],
  })

export type RegisterFormInput = z.input<typeof RegisterFormSchema>
export type RegisterFormValues = z.output<typeof RegisterFormSchema>

export const ForgotPasswordFormSchema = z.object({
  email: EmailSchema,
})

export type ForgotPasswordFormInput = z.input<typeof ForgotPasswordFormSchema>
export type ForgotPasswordFormValues = z.output<typeof ForgotPasswordFormSchema>

export const ResetPasswordFormSchema = z
  .object({
    newPassword: NewPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    message: "The passwords do not match.",
    path: ["confirmPassword"],
  })

export type ResetPasswordFormInput = z.input<typeof ResetPasswordFormSchema>
export type ResetPasswordFormValues = z.output<typeof ResetPasswordFormSchema>

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

/**
 * The register form minus `confirmPassword`.
 *
 * The backend's DTO is a closed object, so sending the extra key is a 400 rather
 * than an ignored field. Dropping it here — in a schema the hook parses through —
 * means it cannot be forgotten at a call site.
 *
 * Spelled with an explicit `pick` rather than a destructuring `omit`, because the
 * obvious `({ confirmPassword, ...body }) => body` leaves an unused binding that
 * `@typescript-eslint/no-unused-vars` rejects, and silencing that rule is a worse
 * trade than naming the three fields that do travel.
 */
export const RegisterRequestSchema = RegisterFormSchema.transform((values) => ({
  displayName: values.displayName,
  email: values.email,
  password: values.password,
}))

export const ResetPasswordRequestSchema = z.object({
  token: SingleUseTokenSchema,
  newPassword: NewPasswordSchema,
})

export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>
