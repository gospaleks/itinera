import { UserCircleIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { PageHeader } from "@/components/common/AppShell"
import { useAuth } from "@/features/auth/hooks/useAuth"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"

/**
 * Placeholder. Stage 5 builds the real page: profile, the eleven-field travel
 * preferences document, and the security section with change-password — all on
 * the D8 field components this stage put in place.
 */
export default function ProfilePage() {
  const { user } = useAuth()

  return (
    <>
      <PageHeader title="Profile" />

      <div className="flex flex-1 items-center justify-center p-6">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={UserCircleIcon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>
              {user === null ? "Profile" : user.displayName}
            </EmptyTitle>
            <EmptyDescription>
              Your travel preferences and account settings arrive in stage 5.
              The agent already plans against these preferences once they are
              set.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    </>
  )
}
