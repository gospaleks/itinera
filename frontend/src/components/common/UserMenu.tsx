import { useNavigate } from "react-router"
import {
  Logout01Icon,
  LogoutSquare01Icon,
  Moon02Icon,
  Sun03Icon,
  UnfoldMoreIcon,
  UserCircleIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { appRoutes } from "@/config/appRoutes"
import { useAuth } from "@/features/auth/hooks/useAuth"
import { useLogout } from "@/features/auth/hooks/useLogout"
import { useLogoutAll } from "@/features/auth/hooks/useLogoutAll"
import { useResolvedTheme, useTheme } from "@/components/theme/ThemeProvider"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenuButton } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"

/** Two letters is enough to read at 32px, and a long name would overflow the circle. */
function initialsOf(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean)

  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()

  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase()
}

export function UserMenu() {
  const navigate = useNavigate()
  const { user, isUserLoading } = useAuth()
  const { setTheme } = useTheme()
  const resolvedTheme = useResolvedTheme()
  const logout = useLogout()
  const logoutAll = useLogoutAll()

  // A skeleton rather than a spinner: the row's shape is known, so holding it
  // keeps the sidebar footer from reflowing the moment the profile lands.
  if (isUserLoading || user === null) {
    return (
      <div className="flex items-center gap-2 p-2">
        <Skeleton className="size-8 shrink-0 rounded-full" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3 w-32" />
        </div>
      </div>
    )
  }

  const nextTheme = resolvedTheme === "dark" ? "light" : "dark"

  // Both sign-out mutations are bare `mutate()` calls with **no callbacks**, and
  // that is deliberate rather than an omission.
  //
  // Each one unmounts this component as part of succeeding: clearing the token
  // flips `AuthProvider` to unauthenticated and `ProtectedRoute` redirects, so
  // the sidebar goes with it. React Query runs the callbacks passed to
  // `mutate(vars, { … })` only while the observer still has listeners
  // (`mutationObserver.js:77`), so a toast or a `navigate()` written here is
  // silently dropped — which is exactly the bug this replaced: signing out
  // worked, the confirmation never appeared, and the redirect that did happen
  // came from `ProtectedRoute` rather than from the code that looked responsible.
  //
  // The outcomes live in the hooks, whose callbacks belong to the mutation.
  const isSigningOut = logout.isPending || logoutAll.isPending

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <SidebarMenuButton size="lg" disabled={isSigningOut}>
            <Avatar className="size-8 rounded-full">
              {Boolean(user.avatarUrl) && (
                <AvatarImage src={user.avatarUrl ?? undefined} alt="" />
              )}
              <AvatarFallback className="rounded-full text-xs">
                {initialsOf(user.displayName)}
              </AvatarFallback>
            </Avatar>

            <div className="flex min-w-0 flex-1 flex-col text-left leading-tight">
              <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                {user.displayName}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {user.email}
              </span>
            </div>

            {!user.emailVerified && (
              <Badge variant="secondary" className="shrink-0">
                Unverified
              </Badge>
            )}

            <HugeiconsIcon icon={UnfoldMoreIcon} aria-hidden="true" />
          </SidebarMenuButton>
        }
      />

      <DropdownMenuContent align="end" side="top" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => void navigate(appRoutes.profile)}>
            <HugeiconsIcon icon={UserCircleIcon} aria-hidden="true" />
            Profile
          </DropdownMenuItem>

          <DropdownMenuItem onClick={() => setTheme(nextTheme)}>
            <HugeiconsIcon
              icon={resolvedTheme === "dark" ? Sun03Icon : Moon02Icon}
              aria-hidden="true"
            />
            Switch to {nextTheme} theme
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => logout.mutate()}
            disabled={isSigningOut}
          >
            <HugeiconsIcon icon={Logout01Icon} aria-hidden="true" />
            Log out
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={() => logoutAll.mutate()}
            disabled={isSigningOut}
          >
            <HugeiconsIcon icon={LogoutSquare01Icon} aria-hidden="true" />
            Log out of all devices
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
