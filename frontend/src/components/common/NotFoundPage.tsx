import { Link } from "react-router"
import { Compass01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { appRoutes } from "@/config/appRoutes"
import { useAuth } from "@/features/auth/hooks/useAuth"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"

export default function NotFoundPage() {
  const { status } = useAuth()
  const home = status === "authenticated" ? appRoutes.chat : appRoutes.login

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HugeiconsIcon icon={Compass01Icon} aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Nothing at this address</EmptyTitle>
          <EmptyDescription>
            The page you asked for does not exist. It may have moved, or the
            link may be incomplete.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button render={<Link to={home} />}>
            {status === "authenticated" ? "Back to chat" : "Go to sign in"}
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  )
}
