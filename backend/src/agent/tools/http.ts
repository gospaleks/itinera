import type { z } from 'zod';

/**
 * The outbound HTTP seam shared by every native tool.
 *
 * This is the first outbound HTTP in `src/`, so it also sets the convention.
 * Three things it settles:
 *
 * 1. **The runtime's own `fetch`, not an HTTP client.** The whole surface is a
 *    handful of GET requests with a query string and a JSON body — no auth, no
 *    retries, no interceptors. `fetch` + `URLSearchParams` + `AbortSignal`
 *    covers it inside this one file, and the helper below has to Zod-parse the
 *    response anyway, which no client does for us. A dependency here would sit
 *    under this function rather than replace it, while adding a tree to a
 *    project that keeps a supply-chain assertion in its test suite
 *    (`src/__tests__/supply-chain.spec.ts`). Rationale and the rejected
 *    alternative are recorded in docs/02-tech-stack.md.
 * 2. **`fetch` is a parameter, not a global reference.** Injecting it is what
 *    lets a unit spec drive these clients without a network, matching how the
 *    agent takes its models and its profile loader as parameters. The repository
 *    contains no `jest.mock` call and this does not introduce the first one.
 * 3. **Failures are typed and thrown here, and caught at the tool boundary.**
 *    Clients throw `UpstreamError`; tools translate it into a result the model
 *    can explain. Nothing from this file may escape into the agent stream — see
 *    the note on `UpstreamError`.
 */

/**
 * How long any single upstream call may take.
 *
 * Deliberately not an environment variable, by the test in
 * docs/03-backend-conventions.md §7.1: an operator could not be right to change
 * it for their deployment. It is bounded by what a *user* will wait for rather
 * than by what the upstream needs — this runs inside a chat turn that is already
 * streaming, and a tool that hangs holds the whole reply open.
 */
export const TOOL_HTTP_TIMEOUT_MS = 8_000;

/** The global `fetch`, as a type, so a spec can substitute one. */
export type ToolFetch = typeof globalThis.fetch;

/**
 * What every tool factory accepts.
 *
 * All optional with sane defaults, because production passes none of them: the
 * defaults *are* the production configuration. They exist for the unit specs.
 */
export interface ToolHttpDeps {
  /** Defaults to the global `fetch`. */
  fetch?: ToolFetch;
  /** Defaults to {@link TOOL_HTTP_TIMEOUT_MS}. */
  timeoutMs?: number;
  /**
   * Defaults to `() => new Date()`.
   *
   * Only the weather tool needs it, to decide whether a requested date is inside
   * the forecast horizon. A parameter rather than a direct `new Date()` because
   * docs/03-backend-conventions.md §10 requires a fixed clock in tests, and that
   * check is otherwise untestable without waiting for the calendar.
   */
  now?: () => Date;
}

/** Why an upstream call did not produce a usable answer. */
export type UpstreamFailureKind = 'timeout' | 'network' | 'http' | 'malformed';

/**
 * A failed upstream call.
 *
 * Not a `DomainException`, and that is the point. A `DomainException` is a
 * request that failed; this is a *tool* that failed, inside a response that has
 * already started streaming. `AllExceptionsFilter` returns early once
 * `response.headersSent` (CLAUDE.md §4.5.17), so an exception raised here could
 * never produce the error envelope — it would truncate the user's reply instead.
 * Every tool therefore catches this and returns a result describing the failure,
 * which is also what Mastra's own built-in tools do: *"Failures don't throw. The
 * tool returns `isError: true` with the reason in `content`, so the agent can
 * retry or explain the problem."*
 */
export class UpstreamError extends Error {
  constructor(
    readonly kind: UpstreamFailureKind,
    message: string,
    /** Present only when `kind` is `'http'`. */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

interface RequestJsonOptions<TSchema extends z.ZodType> {
  /** Validates the response body. The parsed value is what callers receive. */
  schema: TSchema;
  /** The caller's signal — the agent forwards the HTTP request's own. */
  signal?: AbortSignal;
  fetch?: ToolFetch;
  timeoutMs?: number;
}

/**
 * GETs JSON and parses it, or throws {@link UpstreamError}.
 *
 * The response is parsed rather than cast. These payloads are parallel arrays
 * and optional fields from a service we do not control, and `noUncheckedIndexedAccess`
 * would otherwise be argued with rather than satisfied — a schema turns a shape
 * change upstream into one clean `malformed` failure instead of an
 * `undefined` surfacing three layers away.
 */
export async function requestJson<TSchema extends z.ZodType>(
  url: URL,
  options: RequestJsonOptions<TSchema>,
): Promise<z.infer<TSchema>> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeout = AbortSignal.timeout(
    options.timeoutMs ?? TOOL_HTTP_TIMEOUT_MS,
  );

  // Combined so the upstream call ends on whichever comes first: our own
  // deadline, or the client hanging up mid-stream.
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;

  let response: Response;

  try {
    response = await fetchImpl(url, {
      signal,
      headers: { accept: 'application/json' },
    });
  } catch (cause) {
    // The caller went away. That is not an upstream failure and must not be
    // reported to the model as one — there is nobody left to read the answer.
    if (options.signal?.aborted) {
      throw cause;
    }

    throw timeout.aborted
      ? new UpstreamError('timeout', `${url.host} did not respond in time`)
      : new UpstreamError('network', `${url.host} could not be reached`);
  }

  if (!response.ok) {
    throw new UpstreamError(
      'http',
      `${url.host} responded ${response.status}`,
      response.status,
    );
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new UpstreamError('malformed', `${url.host} did not return JSON`);
  }

  const parsed = options.schema.safeParse(payload);

  if (!parsed.success) {
    throw new UpstreamError(
      'malformed',
      `${url.host} returned an unexpected shape`,
    );
  }

  return parsed.data;
}

/**
 * Turns a thrown error into a sentence the agent can say to the user.
 *
 * Anything that is not an `UpstreamError` is genuinely unexpected — a bug in a
 * client, not a bad day for a third party — so it gets a deliberately vague
 * message. The detail belongs in the logs, not in a travel itinerary.
 */
export function describeUpstreamFailure(
  error: unknown,
  service: string,
): string {
  if (!(error instanceof UpstreamError)) {
    return `The ${service} lookup failed unexpectedly.`;
  }

  switch (error.kind) {
    case 'timeout':
      return `The ${service} service did not respond in time.`;
    case 'network':
      return `The ${service} service could not be reached.`;
    case 'malformed':
      return `The ${service} service returned data in an unexpected format.`;
    case 'http':
      return `The ${service} service returned an error (HTTP ${error.status}).`;
  }
}
