import { useState } from "react"
import { Outlet } from "react-router"

import { AppSidebar } from "@/components/common/AppSidebar"
import { VerifyEmailBanner } from "@/components/common/VerifyEmailBanner"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"

/**
 * The registry's cookie name, restated because it is a private constant.
 *
 * `sidebar.tsx:29` declares `SIDEBAR_COOKIE_NAME` and does not export it. This
 * is one duplicated string rather than a `LOCAL EDIT` to a CLI-owned file
 * (conventions §2.2), and the failure mode if the registry ever renames it is
 * the mild one: the sidebar stops remembering its state, rather than anything
 * breaking.
 */
const SIDEBAR_STATE_COOKIE = "sidebar_state"

/**
 * Whether the sidebar starts expanded.
 *
 * **The registry writes this cookie and nothing reads it back**, which is not an
 * oversight in the component — it is a Next.js component, where the *server*
 * reads the cookie and passes `defaultOpen`. In a Vite SPA there is no server,
 * so `defaultOpen` keeps its default of `true` and the sidebar springs open on
 * every reload no matter what the user chose. Reading it here is the SPA's half
 * of a contract the registry only wrote one side of.
 *
 * Absent or unparseable means expanded: a first visit should see the navigation.
 */
function readSidebarPreference(): boolean {
  const match = new RegExp(
    `(?:^|;\\s*)${SIDEBAR_STATE_COOKIE}=(true|false)`
  ).exec(document.cookie)

  return match ? match[1] === "true" : true
}

/**
 * The frame every authenticated screen renders into.
 *
 * A collapsible left sidebar, a slim header, and the page. The sidebar collapses
 * to a 48 px rail on desktop (`collapsible="icon"` — see `AppSidebar`) and swaps
 * itself for a sheet below the breakpoint, so there is one layout rather than
 * two.
 *
 * The page title lives in the header and is supplied by each page through
 * `PageHeader`, not by a route-to-title map: a chat's title is the thread's and
 * changes while you are looking at it, which no static map can express.
 */
export function AppShell() {
  // Read once, at mount. `SidebarProvider` only consumes `defaultOpen` as a
  // `useState` initialiser, so a later re-read would be ignored anyway — but
  // reading `document.cookie` during every render is an untracked read of
  // external mutable state, which is the kind of thing the React Compiler is
  // right to dislike (conventions §14.8).
  const [defaultOpen] = useState(readSidebarPreference)

  return (
    <TooltipProvider>
      {/*
        The shell is a **bounded-height** column, and every link in the chain
        below says so. The registry ships the wrapper as `min-h-svh` — a
        *minimum*, which lets the page grow with its content — and that is right
        for an ordinary document and wrong for a chat: with no definite height
        anywhere, the transcript grows the page instead of scrolling inside it,
        the composer scrolls off the bottom, and the scroll container never
        becomes scrollable at all, so the mouse wheel does nothing.

        So: `h-svh` makes the height definite, `overflow-hidden` stops the
        document itself from scrolling, and each descendant carries `min-h-0` so
        it may shrink below its content — which a flex item does not do by
        default, and which is what actually hands the overflow to the scroller.
      */}
      <SidebarProvider
        defaultOpen={defaultOpen}
        className="h-svh overflow-hidden"
      >
        <AppSidebar />

        <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
          <VerifyEmailBanner />

          <div className="flex min-h-0 flex-1 flex-col">
            <Outlet />
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}

/**
 * The slim per-page header.
 *
 * Rendered by the page rather than by the shell so that the title and the
 * actions beside it belong to whoever knows them. `SidebarTrigger` is here
 * because it must appear on every page — it is the only way back to the
 * navigation once the sidebar is collapsed or off-canvas.
 */
export function PageHeader({
  title,
  actions,
}: {
  title: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
      <SidebarTrigger />

      <h1 className="min-w-0 flex-1 truncate font-heading text-sm font-medium">
        {title}
      </h1>

      {Boolean(actions) && (
        <div className="flex shrink-0 items-center gap-1">{actions}</div>
      )}
    </header>
  )
}
