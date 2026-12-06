import { createContext } from "react"

import type { User } from "@/features/auth/api/schemas"

/**
 * The context object alone, with no component and no hook beside it.
 *
 * That split is not fussiness: `react-refresh/only-export-components` fails a
 * module that exports both a component and a non-component, and the rule is
 * switched off only for the CLI-owned directories. `ThemeProvider.tsx` needed an
 * eslint-disable for exactly this; keeping the context, the provider and the hook
 * in three files means nothing here needs one.
 */

export type AuthStatus = "authenticated" | "unauthenticated"

export interface AuthContextValue {
  status: AuthStatus
  /** Present exactly when `status === "authenticated"`. */
  user: User | null
  /**
   * True while `GET /users/me` is in flight for a session we already know exists.
   * The shell renders skeletons on this rather than blocking, because the token
   * is already valid — only the profile is still arriving.
   */
  isUserLoading: boolean
  /**
   * True until the boot refresh has answered — which, against an API that has
   * scaled to zero, is the ~25 s it takes to start (ADR-0009). Only meaningful
   * on the public screens: for a browser with a session hint, nothing renders
   * until it is false anyway.
   */
  awaitingServer: boolean
}

export const AuthContext = createContext<AuthContextValue | undefined>(
  undefined
)
