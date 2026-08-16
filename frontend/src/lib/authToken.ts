/**
 * The access token, held in a module-level variable and nowhere else.
 *
 * Two constraints shape this file, both from plan 04 D3.
 *
 * **It must be readable synchronously from non-React code.** The axios request
 * interceptor and stage 3's chat transport `fetch` both need the current token
 * at the moment they build a request, and neither is a component. React state
 * cannot serve that; a module variable can.
 *
 * **The token never leaves memory.** Not `localStorage`, not `sessionStorage`,
 * not a cookie we set ourselves — a backend mandate, and the reason identity
 * survives a reload through `POST /auth/refresh` (whose own token is an
 * httpOnly cookie the client cannot read) rather than through storage.
 *
 * The subscription exists so stage 2's `AuthProvider` can mirror this value
 * into React state without this module importing React — which would drag a
 * component-tree dependency into the axios layer for nothing.
 */

let accessToken: string | null = null

const listeners = new Set<() => void>()

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  if (accessToken === token) return

  accessToken = token
  listeners.forEach((listener) => listener())
}

export function clearAccessToken(): void {
  setAccessToken(null)
}

/** Returns an unsubscribe function, so it composes with `useSyncExternalStore`. */
export function subscribeToAccessToken(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
