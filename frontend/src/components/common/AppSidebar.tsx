import { NavLink, useLocation, useNavigate } from "react-router"
import {
  Add01Icon,
  Luggage01Icon,
  Ticket01Icon,
  Message01Icon,
  UserCircleIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { appRoutes } from "@/config/appRoutes"
import { Brand } from "@/components/common/Brand"
import { UserMenu } from "@/components/common/UserMenu"
import { Button } from "@/components/ui/button"
import { useAgentCapabilities } from "@/features/chat/hooks/useAgentStatus"
import { ThreadList } from "@/features/threads/components/ThreadList"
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
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

/**
 * The destinations, in the order they are used.
 *
 * `supply` marks the one that exists only when the deployment has the travel
 * supply feature on. It is filtered rather than conditionally built, so this
 * stays a module-level constant — a hoisted array is not rebuilt per render
 * (`rendering-hoist-jsx`).
 */
const NAV_ITEMS = [
  { to: appRoutes.chat, label: "Chat", icon: Message01Icon },
  { to: appRoutes.trips, label: "Trips", icon: Luggage01Icon },
  {
    to: appRoutes.bookings,
    label: "Bookings",
    icon: Ticket01Icon,
    supply: true,
  },
  { to: appRoutes.profile, label: "Profile", icon: UserCircleIcon },
] as const

/**
 * The application sidebar, in two states.
 *
 * ## What the 48 px rail keeps, and why the conversation list is not on the list
 *
 * `collapsible="icon"` leaves a `--sidebar-width-icon` rail rather than removing
 * the sidebar. Four things survive into it, and they are the four the product
 * needs at any width: **the mark** (identity), **New chat** (the one primary
 * action), **the nav destinations** (where you are), and **the avatar** (who you
 * are). There are three of them, or four where the deployment can make a
 * booking — see the filter in the component.
 *
 * The conversation list is deliberately not among them. It is *content*, not
 * navigation — a thread is identified by its title, and 48 px cannot carry a
 * title. Substituting icons for conversations would give every one of them the
 * same glyph, which is worse than an honest absence; the Chat destination is
 * one click away and expanding is one more. This is the accessory that was cut.
 *
 * ## Everything in the rail names itself
 *
 * An icon with no label is a guess (conventions §13.6), and a rail is nothing
 * but icons. `SidebarMenuButton` takes a `tooltip` and shows it only when
 * collapsed and not on mobile; **New chat** is a `Button` rather than a
 * `SidebarMenuButton` — it is the primary action and keeps its filled treatment
 * — so it composes the same tooltip by hand with the same condition.
 *
 * Labels collapse with `sr-only` rather than `hidden` wherever they are the
 * control's accessible name, so the rail loses the words on screen and keeps
 * them for a screen reader. `display: none` would take them out of both.
 *
 * The mobile sheet is unaffected: the registry swaps the whole component for a
 * `Sheet` below the breakpoint, and none of the `group-data-[collapsible=icon]`
 * rules match there — which is exactly why this is done in CSS and not from
 * `state`, where "collapsed" is a *desktop* fact that stays true while the sheet
 * is open at full width.
 */
export function AppSidebar() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { state, isMobile } = useSidebar()

  /**
   * Bookings only where the deployment can make one.
   *
   * `SUPPLY_PROVIDER=off` means the agent has no booking tool at all — it says
   * so truthfully when asked — so a nav entry would be a door to a room that is
   * not there. `useAgentCapabilities` defaults **optimistic** while the status
   * query is in flight, which is the right way round here: an entry that appears
   * and leads to an empty list is a smaller failure than one that never appears
   * because a status call was slow.
   */
  const { supply } = useAgentCapabilities()
  const navItems = NAV_ITEMS.filter((item) => !("supply" in item) || supply)

  // The one thing CSS cannot express: a tooltip is not a class, so the New chat
  // button reads the state directly. Same predicate the registry applies inside
  // `SidebarMenuButton`, so the two behave identically.
  const tooltipsHidden = state !== "collapsed" || isMobile

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-3">
        <NavLink
          to={appRoutes.chat}
          className="flex items-center px-2 pt-1 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
          aria-label="Itinera home"
        >
          <Brand />
        </NavLink>

        {/* Starting a conversation is the primary action of the whole product,
            so it sits above the nav rather than inside it. It clears the active
            thread; the next message is sent with no threadId and the server
            names the conversation it creates (stage 3).

            It stays a filled `Button` in both states rather than becoming a
            `SidebarMenuButton`: collapsed, it is the one solid accent square in
            a rail of ghost icons, which is what keeps the hierarchy legible at
            48 px instead of flattening the primary action into the nav. */}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                onClick={() => void navigate(appRoutes.chat)}
                className="justify-start group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0!"
              >
                <HugeiconsIcon
                  icon={Add01Icon}
                  data-icon="inline-start"
                  aria-hidden="true"
                />
                <span className="group-data-[collapsible=icon]:sr-only">
                  New chat
                </span>
              </Button>
            }
          />
          <TooltipContent side="right" align="center" hidden={tooltipsHidden}>
            New chat
          </TooltipContent>
        </Tooltip>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => (
                <SidebarMenuItem key={item.to}>
                  {/* `render={<NavLink/>}` rather than a NavLink wrapping the
                      button: it produces one element instead of an anchor around
                      a span, so the focus ring and the active styling land on the
                      thing that is actually interactive. Active state is computed
                      here because NavLink's own render-prop form cannot reach
                      `isActive` through the `render` seam — and it must be a
                      prefix test, since /chat/<threadId> is still "Chat".

                      The label needs no collapse class of its own: the registry
                      clips it with `overflow-hidden` at 32 px, which keeps it in
                      the accessibility tree, and `tooltip` covers the screen. */}
                  <SidebarMenuButton
                    render={<NavLink to={item.to} />}
                    tooltip={item.label}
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

        {/* The zone takes the remaining height and scrolls; the rest of the
            sidebar does not. Its proportions were settled at stage 2 as a
            placeholder so that filling it here changed nothing above it.

            Hidden wholesale in the rail — see the note on this component. The
            group is what carries the class rather than the list inside it, so
            the label, the padding and the scroll container go with it and the
            rail has no empty box where the conversations were. */}
        <SidebarGroup className="min-h-0 flex-1 group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel>Conversations</SidebarGroupLabel>
          <SidebarGroupContent className="scrollbar-thin scrollbar-thumb-sidebar-border scrollbar-track-transparent overflow-y-auto hover:scrollbar-thumb-muted-foreground/50">
            <ThreadList />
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

      {/* The rail is the affordance icon mode needs and offcanvas did not: a
          click target along the sidebar's own edge, so expanding does not mean
          finding the trigger in the page header. `PageHeader`'s `SidebarTrigger`
          and ⌘/Ctrl+B still work; this is the one that is where the eye already
          is. It is `tabIndex={-1}` in the registry, so it adds no stop to the
          keyboard order — the trigger remains the keyboard path. */}
      <SidebarRail />
    </Sidebar>
  )
}
