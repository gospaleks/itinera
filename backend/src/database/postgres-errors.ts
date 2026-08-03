/** PostgreSQL `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

interface DatabaseError {
  code?: unknown;
  constraint?: unknown;
  cause?: unknown;
}

/** How deep to follow `cause`. Drizzle wraps once; the bound is a stop, not a budget. */
const MAX_CAUSE_DEPTH = 5;

/**
 * Recognises a unique-index conflict, structurally rather than by importing
 * pg's error class.
 *
 * A repository translates this into a `null` return instead of asking "does
 * this email already exist?" before inserting. The question has a window in
 * which two concurrent registrations both get "no", and the unique index is the
 * only authority with no such window.
 *
 * Pass `constraint` to be sure which index was hit — a table with two unique
 * indexes would otherwise report the wrong reason.
 *
 * Follows `cause`, because Drizzle raises a `DrizzleQueryError` carrying the
 * driver's error rather than the driver's error itself; the SQLSTATE lives one
 * level down.
 */
export function isUniqueViolation(
  error: unknown,
  constraint?: string,
): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (typeof current !== 'object' || current === null) {
      return false;
    }

    const { code, constraint: violated, cause } = current as DatabaseError;

    if (code === UNIQUE_VIOLATION) {
      return constraint === undefined || violated === constraint;
    }

    current = cause;
  }

  return false;
}
