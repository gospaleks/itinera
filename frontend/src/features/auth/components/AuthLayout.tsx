import type { ReactNode } from "react"
import {
  ArrowUpRight01Icon,
  Calendar03Icon,
  MapsLocation01Icon,
  Message01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Brand } from "@/components/common/Brand"
import { ServerWakeNotice } from "@/features/auth/components/ServerWakeNotice"
import { useAuth } from "@/features/auth/hooks/useAuth"
import { cn } from "@/lib/utils"

/**
 * The frame every auth screen renders into.
 *
 * A split panel rather than a centred card: the five screens are the only part of
 * the application a signed-out visitor sees, so they carry the whole first
 * impression, and a card on an empty background says nothing about what is behind
 * it. The left panel says what the product does; the right does the work.
 *
 * The panel is `hidden lg:flex`, so below `lg` this collapses to exactly the
 * centred column a phone wants, with no second layout to maintain.
 */

const CAPABILITIES = [
  {
    icon: Message01Icon,
    title: "Describe the trip",
    description: "Plain language. Dates, budget, the pace you like.",
  },
  {
    icon: MapsLocation01Icon,
    title: "It looks things up",
    description: "Live weather, exchange rates, places and routes.",
  },
  {
    icon: Calendar03Icon,
    title: "You approve what it saves",
    description: "Nothing is written to your profile without your say-so.",
  },
] as const

/**
 * What the product is, and who built it.
 *
 * One block rather than two: a tagline and an author credit are the same
 * category of thing — a colophon — and the credit floating somewhere else on the
 * screen would be a third element competing with the panel's two real ones.
 *
 * The author's name is the only `text-foreground` token in an otherwise muted
 * block, which is the whole of its emphasis. It needs no badge, no border and no
 * colour, and this application has none to spend on it: the mark carries the
 * only gradient and the only violet (see `Brand`), and everything else is drawn
 * from the zinc-and-blue set.
 *
 * It is rendered twice — once in the panel, once below it — because the panel is
 * `hidden lg:flex` and a phone would otherwise see no credit at all. That is the
 * same two-placement pattern `<Brand />` already uses in this file, and the
 * reason it is a component rather than markup copied twice.
 *
 * The credit links to the project's page on the author's own site rather than to
 * a profile on a code host: the repository is private until after the defence,
 * and the page says what Itinera is to somebody who has not signed up yet.
 *
 * That URL is deliberately not in `src/config/`. That registry is for this
 * application's own API paths and client routes — the two things the path-literal
 * boundary exists to keep enumerable — and a page on another site is neither.
 *
 * ## It is deliberately not repeated behind a session
 *
 * `AppShell` renders no colophon, and the sidebar footer — the structural
 * counterpart of this corner — was considered and declined. The credit belongs
 * to the covers rather than to the tool: these five screens are the whole first
 * impression, while inside the application it would be a line seen on every
 * screen forever, in a footer whose one job is to be the signed-in user's.
 */
function Colophon({ className }: { className?: string }) {
  return (
    <div className={cn("text-xs text-muted-foreground", className)}>
      <p>An agentic travel planner built on the Model Context Protocol.</p>
      <p className="mt-1.5">
        Developed by{" "}
        <a
          href="https://gospaleks.rs/projects/itinera/"
          target="_blank"
          // `noreferrer` implies `noopener` in every browser this project
          // supports, but both are spelled out: the pair is what a reader
          // recognises, and the implication is not obvious at the call site.
          rel="noreferrer noopener"
          className="inline-flex items-center gap-0.5 rounded-sm align-middle underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          gospaleks
          {/* Real text rather than an `aria-label`, so the link announces where
              it goes — "gospaleks, about Itinera on gospaleks.rs" — without
              overriding the name the sighted reader sees. The trailing arrow
              carries "this leaves the application" visually, so neither
              audience is told less than the other. */}
          <span className="sr-only">, about Itinera on gospaleks.rs</span>
          <HugeiconsIcon
            icon={ArrowUpRight01Icon}
            className="size-3.5 shrink-0"
            aria-hidden="true"
          />
        </a>
      </p>
    </div>
  )
}

export function AuthLayout({
  title,
  description,
  children,
  footer,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
}) {
  const { awaitingServer } = useAuth()

  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="hidden flex-col justify-between border-r bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <Brand size="lg" />

        <div className="flex flex-col gap-8">
          <p className="max-w-sm font-heading text-2xl leading-snug tracking-tight text-balance">
            Plan a trip by talking it through.
          </p>

          <ul className="flex max-w-sm flex-col gap-5">
            {CAPABILITIES.map((capability) => (
              <li key={capability.title} className="flex gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-accent text-sidebar-accent-foreground">
                  <HugeiconsIcon
                    icon={capability.icon}
                    className="size-4"
                    aria-hidden="true"
                  />
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">
                    {capability.title}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {capability.description}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <Colophon />
      </aside>

      {/* A column rather than a centred row, so the credit can sit on the bottom
          edge below `lg` while `m-auto` keeps the form optically centred in
          whatever space is left. When the form outgrows the viewport the auto
          margins collapse to zero and the content simply flows. */}
      <main className="flex flex-col items-center p-6 sm:p-10">
        <div className="m-auto flex w-full max-w-sm flex-col gap-8">
          <div className="flex flex-col gap-2 lg:hidden">
            <Brand size="lg" />
          </div>

          <header className="flex flex-col gap-2">
            <h1 className="font-heading text-2xl font-semibold tracking-tight">
              {title}
            </h1>
            {Boolean(description) && (
              <p className="text-sm text-muted-foreground">{description}</p>
            )}
          </header>

          {/* Under the heading rather than beside the submit button: it is read
              before the form is filled in, which is when it is useful. */}
          {awaitingServer && <ServerWakeNotice />}

          {children}

          {Boolean(footer) && (
            <div className="text-center text-sm text-muted-foreground">
              {footer}
            </div>
          )}
        </div>

        <Colophon className="pt-10 text-center lg:hidden" />
      </main>
    </div>
  )
}
