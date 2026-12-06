/**
 * Whether this browser last had a session — a hint for the boot screen, and
 * nothing more.
 *
 * ## Why this exists
 *
 * The API scales to zero when idle (ADR-0009), so the first request after a
 * quiet spell waits ~25 s for a replica to start. At boot that first request is
 * `POST /auth/refresh`, and it is sent to *every* visitor, because the refresh
 * cookie is httpOnly and the client cannot tell whether it exists. Gating the
 * whole application on it made a first-time visitor — the person most likely to
 * arrive from a portfolio link — stare at a spinner for half a minute before
 * seeing a sign-in form they could have been typing into.
 *
 * So the boot gate is kept only for a browser that had a session the last time
 * it looked. Everyone else gets the public screens at once, while the same
 * refresh runs in the background and wakes the API as they type.
 *
 * ## Why storing it does not contradict "the token never leaves memory"
 *
 * It is a boolean, not a credential. It cannot authenticate anything, reveals
 * nothing an attacker with access to this storage could not see by loading the
 * page, and the server never reads it. Wrong in either direction it costs one
 * screen: a stale `true` shows the boot gate to a visitor who then lands on
 * sign-in, and a missing `true` shows sign-in for a moment before `GuestRoute`
 * moves a restored session on to where it was going.
 *
 * ## Unreadable storage means the old behaviour
 *
 * Storage can throw — disabled cookies and site data, some private modes — and
 * the safe reading of "cannot tell" is the gated boot this file exists to skip,
 * which is correct for everybody and merely slower for some.
 */

const STORAGE_KEY = "itinera.had-session"

export function hasSessionHint(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1"
  } catch {
    return true
  }
}

export function writeSessionHint(hadSession: boolean): void {
  try {
    if (hadSession) window.localStorage.setItem(STORAGE_KEY, "1")
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing to do: an unwritable hint reads back as "cannot tell", which is
    // the gated boot — see the note on `hasSessionHint`.
  }
}
