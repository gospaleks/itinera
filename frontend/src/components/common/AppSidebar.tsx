import { NavLink, useLocation, useNavigate } from "react-router"
import {
  Add01Icon,
  Luggage01Icon,
  Message01Icon,
  UserCircleIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { appRoutes } from "@/config/appRoutes"
import { Brand } from "@/components/common/Brand"
import { UserMenu } from "@/components/common/UserMenu"
import { Button } from "@/components/ui/button"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"

const NAV_ITEMS = [
  { to: appRoutes.chat, label: "Chat", icon: Message01Icon },
  { to: appRoutes.trips, label: "Trips", icon: Luggage01Icon },
  { to: appRoutes.profile, label: "Profile", icon: UserCircleIcon },
] as const

export function AppSidebar() {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  return (
    <Sidebar collapsible="offcanvas">
      <SidebarHeader className="gap-3">
        <NavLink
          to={appRoutes.chat}
          className="flex items-center px-2 pt-1"
          aria-label="Itinera home"
        >
          <Brand />
        </NavLink>

        {/* Starting a conversation is the primary action of the whole product,
            so it sits above the nav rather than inside it. It clears the active
            thread; the next message is sent with no threadId and the server
            names the conversation it creates (stage 3). */}
        <Button
          onClick={() => void navigate(appRoutes.chat)}
          className="justify-start"
        >
          <HugeiconsIcon
            icon={Add01Icon}
            data-icon="inline-start"
            aria-hidden="true"
          />
          New chat
        </Button>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => (
                <SidebarMenuItem key={item.to}>
                  {/* `render={<NavLink/>}` rather than a NavLink wrapping the
                      button: it produces one element instead of an anchor around
                      a span, so the focus ring and the active styling land on the
                      thing that is actually interactive. Active state is computed
                      here because NavLink's own render-prop form cannot reach
                      `isActive` through the `render` seam — and it must be a
                      prefix test, since /chat/<threadId> is still "Chat". */}
                  <SidebarMenuButton
                    render={<NavLink to={item.to} />}
                    isActive={
                      pathname === item.to || pathname.startsWith(`${item.to}/`)
                    }
                  >
                    <HugeiconsIcon icon={item.icon} aria-hidden="true" />
                    {item.label}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* THREAD LIST — owned by stage 3.
            The zone is here rather than added later so the sidebar's proportions
            are settled now: it takes the remaining height and scrolls, the rest
            of the sidebar does not. Stage 3 fills it from GET /agent/threads
            with the row actions the Design blueprint specifies (rename, delete),
            and the "New conversation" placeholder for a thread whose title has
            not been generated yet. */}
        <SidebarGroup className="min-h-0 flex-1">
          <SidebarGroupLabel>Conversations</SidebarGroupLabel>
          <SidebarGroupContent className="overflow-y-auto">
            <p className="px-2 py-1.5 text-xs text-muted-foreground">
              Your conversations will appear here.
            </p>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <UserMenu />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
