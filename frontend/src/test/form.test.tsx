import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { z } from "zod"

import InputField from "@/components/forms/fields/InputField"
import PasswordInputField from "@/components/forms/fields/PasswordInputField"
import { Button } from "@/components/ui/button"
import { FieldGroup } from "@/components/ui/field"

/**
 * The D8 form layer — the wiring every form in the application inherits.
 *
 * Three claims, and each one has already been a real defect somewhere:
 *
 * 1. **The label is bound to the control.** `FormBase` renders `FieldLabel
 *    htmlFor={field.name}` and hands the child `id: field.name`
 *    (`FormBase.tsx:71`, `:80`). If those two ever stop agreeing, every form in
 *    the application loses its labels at once and nothing looks different on
 *    screen.
 * 2. **An invalid submit renders the schema's message**, through `FieldError`
 *    and the `aria-invalid` flag — which is the entire reason a page never
 *    writes a `Controller` by hand (conventions §10).
 * 3. **`PasswordInputField`'s accessible name is its label**, not "Password".
 *    Stage 2 found a stray `aria-label="Password"` on the input that silently
 *    overrode the `FieldLabel` (§4.8.26), so "Confirm new password" and
 *    "Current password" would both have announced as "Password". This asserts
 *    the fix rather than trusting the comment that replaced it.
 *
 * The schema is a throwaway rather than a feature's real one: what is under test
 * is the layer, and a feature schema would make the spec fail when a product
 * rule changed.
 */

const TestSchema = z.object({
  email: z.string().min(1, "Email is required.").email("That is not an email."),
  password: z.string().min(12, "Use at least 12 characters."),
})

type TestValues = z.infer<typeof TestSchema>

function TestForm({ onValid }: { onValid: (values: TestValues) => void }) {
  const form = useForm<TestValues, unknown, TestValues>({
    resolver: zodResolver(TestSchema),
    defaultValues: { email: "", password: "" },
  })

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate>
      <FieldGroup>
        <InputField
          control={form.control}
          name="email"
          label="Email"
          type="email"
        />
        <PasswordInputField
          control={form.control}
          name="password"
          label="Confirm new password"
        />
        <Button type="submit">Save</Button>
      </FieldGroup>
    </form>
  )
}

describe("the D8 form layer", () => {
  it("binds each label to its own control", () => {
    render(<TestForm onValid={vi.fn()} />)

    // `getByLabelText` resolves through htmlFor/id, so it passing *is* the
    // assertion — a broken binding throws here rather than returning null.
    expect(screen.getByLabelText("Email")).toHaveAttribute("name", "email")
    expect(screen.getByLabelText("Confirm new password")).toHaveAttribute(
      "name",
      "password"
    )
  })

  it("gives the password input the label's name, not a generic one", () => {
    render(<TestForm onValid={vi.fn()} />)

    expect(screen.getByLabelText("Confirm new password")).toHaveAccessibleName(
      "Confirm new password"
    )
    expect(screen.queryByLabelText("Password")).toBeNull()

    // The one aria-label the component may legitimately carry is on the
    // visibility toggle, where it is the only label there is.
    expect(screen.getByRole("button", { name: "Show password" })).toBeVisible()
  })

  it("renders the schema's message and marks the control invalid", async () => {
    const onValid = vi.fn()
    render(<TestForm onValid={onValid} />)

    screen.getByRole("button", { name: "Save" }).click()

    expect(await screen.findByText("Email is required.")).toBeVisible()
    expect(screen.getByText("Use at least 12 characters.")).toBeVisible()

    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-invalid",
      "true"
    )

    // The submit handler must not have run: validation is the boundary, and a
    // form that calls its mutation with invalid values is the failure this
    // whole layer exists to prevent.
    await waitFor(() => expect(onValid).not.toHaveBeenCalled())
  })
})
