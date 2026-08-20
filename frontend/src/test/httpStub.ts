import axios, { AxiosError, AxiosHeaders } from "axios"
import type {
  AxiosAdapter,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from "axios"

/**
 * The suite's HTTP seam: an axios adapter, not a module mock.
 *
 * ## Why an adapter rather than `vi.mock`
 *
 * The backend contains **zero** `jest.mock` calls by policy (`CLAUDE.md`
 * §4.5.38) and the same argument holds on this side. Mocking `@/lib/session`
 * would replace exactly the thing the smoke test exists to exercise — the
 * single-flight refresh and the boot gate that depends on it — leaving a spec
 * that asserts its own stub. Replacing the *transport* leaves every module under
 * test real: `session.ts`, `axios.ts`, its interceptors and `errors.ts` all run
 * their real code, and only the socket is gone.
 *
 * It also means no `msw`, no `nock` and no service worker, none of which this
 * project would otherwise need.
 *
 * ## The import-order requirement, which is silent when broken
 *
 * `dispatchRequest` resolves `config.adapter || defaults.adapter`
 * (`axios/lib/core/dispatchRequest.js:46`), and `axios.create()` copies
 * `axios.defaults` — including `adapter` — into the instance at **creation**
 * time. `session.ts:47` creates its refresh client at module scope. So if this
 * module were evaluated after `session.ts`, that client would already hold the
 * default `['xhr', 'http', 'fetch']` and would try a real request through jsdom,
 * silently, with the stub sitting unused.
 *
 * Hence `setup.ts` imports this file **first**, before anything reaching into
 * `src/`. `requestLog()` is the check that it worked: a spec asserting the
 * refresh was seen fails loudly if the stub was bypassed.
 */

export interface StubReply {
  status: number
  data?: unknown
  headers?: Record<string, string>
}

/**
 * May return a promise, which is how a spec holds a request open: awaiting a
 * deferred reply is the only way to observe a loading state deterministically
 * rather than by racing it.
 */
type StubHandler = (
  config: InternalAxiosRequestConfig
) => StubReply | Promise<StubReply>

export interface LoggedRequest {
  method: string
  url: string
  params?: unknown
  body?: unknown
}

const handlers = new Map<string, StubHandler>()
const log: LoggedRequest[] = []

function keyOf(method: string, url: string): string {
  return `${method.toUpperCase()} ${url}`
}

/**
 * Registers the answer to one `METHOD path` pair. The path is the one the
 * application passes to axios — `toPath(apiRoutes.auth.refresh())`, say — not
 * the full URL, because `baseURL` is configuration and no spec should have to
 * know it.
 */
export function stubRequest(
  method: string,
  url: string,
  reply: StubReply | StubHandler
): void {
  handlers.set(
    keyOf(method, url),
    typeof reply === "function" ? reply : () => reply
  )
}

/** Every request the application attempted, in order, stubbed or not. */
export function requestLog(): readonly LoggedRequest[] {
  return log
}

export function resetHttpStub(): void {
  handlers.clear()
  log.length = 0
}

const stubAdapter: AxiosAdapter = async (config) => {
  const method = (config.method ?? "get").toUpperCase()
  const url = config.url ?? ""

  log.push({ method, url, params: config.params, body: config.data })

  const handler = handlers.get(keyOf(method, url))

  // An unstubbed request fails the way an unreachable server does, rather than
  // throwing something the application has no branch for. `toApiError` maps a
  // response-less axios error to `NETWORK`, which every caller already handles —
  // so a missing stub degrades a screen instead of exploding inside a render,
  // and `requestLog()` is where it is diagnosed.
  if (!handler) {
    throw new AxiosError(
      `No HTTP stub registered for ${method} ${url}.`,
      AxiosError.ERR_NETWORK,
      config,
      null
    )
  }

  const reply = await handler(config)

  const response: AxiosResponse = {
    data: reply.data,
    status: reply.status,
    statusText: String(reply.status),
    headers: new AxiosHeaders(reply.headers),
    config,
  }

  if (reply.status >= 200 && reply.status < 300) return response

  // Built here rather than left to axios: an adapter owns `validateStatus`, and
  // a resolved non-2xx would reach the response interceptor as a success.
  throw new AxiosError(
    `Request failed with status code ${reply.status}`,
    reply.status >= 500
      ? AxiosError.ERR_BAD_RESPONSE
      : AxiosError.ERR_BAD_REQUEST,
    config,
    null,
    response
  )
}

axios.defaults.adapter = stubAdapter
