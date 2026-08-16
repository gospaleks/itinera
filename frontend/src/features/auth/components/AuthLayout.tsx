import type { ReactNode } from "react"
import {
  Calendar03Icon,
  MapsLocation01Icon,
  Message01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Brand } from "@/components/common/Brand"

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

        <p className="text-xs text-muted-foreground">
          An agentic travel planner built on the Model Context Protocol.
        </p>
      </aside>

      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="flex w-full max-w-sm flex-col gap-8">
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

          {children}

          {Boolean(footer) && (
            <div className="text-center text-sm text-muted-foreground">
              {footer}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
