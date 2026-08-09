import type { ToolFetch } from '../tools';

/**
 * Test doubles for the native tools' two outside dependencies: the network and
 * the clock.
 *
 * **Why the network is faked here when the database and the mail server are
 * not.** docs/03-backend-conventions.md §10 forbids mocking the database
 * because the SQL is part of what is under test, and the e2e suite reads real
 * mail out of Mailpit because a token only exists in readable form inside the
 * message. Neither reason transfers to Open-Meteo and Frankfurter: they are
 * third-party services that are rate-limited, non-deterministic day to day
 * (today's forecast is not tomorrow's), and unreachable offline. That is the
 * same reasoning `test/support/test-app.ts` gives for substituting the language
 * model, and the plan's own DoD requires mocked HTTP for these two tools.
 *
 * What is *not* faked is the parsing: these stubs return real `Response`
 * objects, so `response.ok`, the status code and `.json()` all behave as they
 * do in production.
 */

export interface StubbedResponse {
  /** Defaults to 200. */
  status?: number;
  /** Serialised as JSON. Ignored when `text` or `networkError` is set. */
  body?: unknown;
  /** A non-JSON body, for the "upstream returned HTML" case. */
  text?: string;
  /** Reject instead of responding, as a DNS or connection failure would. */
  networkError?: boolean;
}

export interface FetchStub {
  fetch: ToolFetch;
  /** Every URL requested, in order. */
  calls: URL[];
}

/**
 * A `fetch` that answers from a queue.
 *
 * A request past the end of the queue throws rather than returning something
 * plausible — a tool making an unexpected extra call is a defect, and several
 * specs assert on exactly that by queueing fewer responses than a naive
 * implementation would consume.
 */
export function stubFetch(responses: StubbedResponse[]): FetchStub {
  const queue = [...responses];
  const calls: URL[] = [];

  const fetch: ToolFetch = (input) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL
        ? input.toString()
        : input.url,
    );
    calls.push(url);

    const next = queue.shift();

    if (!next) {
      throw new Error(`Unexpected request to ${url.href}`);
    }

    if (next.networkError) {
      return Promise.reject(new TypeError('fetch failed'));
    }

    if (next.text !== undefined) {
      return Promise.resolve(
        new Response(next.text, { status: next.status ?? 200 }),
      );
    }

    return Promise.resolve(
      new Response(JSON.stringify(next.body ?? null), {
        status: next.status ?? 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  };

  return { fetch, calls };
}

export interface RecordedProgress {
  type: string;
  data: unknown;
  transient?: boolean;
}

export interface ProgressRecorder {
  chunks: RecordedProgress[];
  /** Stands in for Mastra's `ToolStream`; only `custom` is ever called. */
  writer: { custom: (chunk: RecordedProgress) => Promise<void> };
}

export function recordProgress(): ProgressRecorder {
  const chunks: RecordedProgress[] = [];

  return {
    chunks,
    writer: {
      custom: (chunk) => {
        chunks.push(chunk);
        return Promise.resolve();
      },
    },
  };
}

/** A clock frozen at a date, for the forecast-horizon check. */
export const fixedClock = (iso: string) => () => new Date(iso);

interface RunToolOptions {
  writer?: ProgressRecorder['writer'];
  signal?: AbortSignal;
}

/**
 * Invokes a tool's `execute` the way Mastra would.
 *
 * The two casts are the whole reason this helper exists rather than being
 * inlined: `ToolExecuteContext` carries `mastra`, `workspace`, `browser` and
 * several other fields a tool may reach for, and none of these two tools do.
 * Constructing a faithful one would be a fixture that asserts nothing. Keeping
 * the casts in one documented place beats repeating them in every spec.
 */
export async function runTool<TOutput>(
  tool: { execute?: (input: never, context: never) => Promise<unknown> },
  input: Record<string, unknown>,
  options: RunToolOptions = {},
): Promise<TOutput> {
  if (!tool.execute) {
    throw new Error('Tool has no execute function');
  }

  const context = {
    requestContext: undefined,
    abortSignal: options.signal,
    writer: options.writer,
    observe: {
      span: <T>(_name: string, fn: () => T) => fn(),
      log: () => undefined,
    },
  };

  return (await tool.execute(input as never, context as never)) as TOutput;
}
