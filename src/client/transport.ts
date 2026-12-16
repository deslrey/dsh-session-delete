/**
 * Browser transport to the Host route.
 *
 * One JSON body in, one JSON answer out. An unreadable or non-200 answer
 * throws; a domain refusal (`ok: false`) is a normal answer the dialog renders.
 * Timeouts abort the wait and surface as an `AbortError`, which the dialog
 * reports as an unknown outcome.
 */
import {
  DELETE_ROUTE,
  type DeleteAnswer,
  type DeleteRequest,
  type GhostsAnswer,
  type GhostsRequest,
  type HostAnswer,
  type RequestBody,
  type SuppressAnswer,
  type SuppressRequest,
} from '../shared/protocol.js'

/** How long one delete request may take before the dialog reports an unknown outcome. */
export const REQUEST_TIMEOUT_MS = 20_000

/** How long the background ghost queries may take; they never block the UI. */
export const GHOST_REQUEST_TIMEOUT_MS = 8_000

/** Shells that host the page in another execution context install a Fetch carrier before boot. */
interface TransportCarrier {
  readonly fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
}

/**
 * Resolve the page's Fetch carrier: a shell that hosts the Harness in another
 * execution context installs one before boot, and a served page has none.
 * @returns the Fetch-shaped function the page can use.
 */
function pageFetch(): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> {
  const carrier = (globalThis as { readonly __DSH_TRANSPORT__?: TransportCarrier }).__DSH_TRANSPORT__?.fetch
  return typeof carrier === 'function' ? carrier : (input, init) => fetch(input, init)
}

/**
 * Post one request to the Host route and decode the answer.
 * @param payload - action body, such as `{ action: 'delete', sessionId }`.
 * @param timeoutMs - abort the wait after this many milliseconds.
 * @returns the decoded Host answer.
 */
async function requestHost<T extends HostAnswer>(payload: RequestBody, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const url = new URL(DELETE_ROUTE, document.baseURI)
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, timeoutMs)
  try {
    const response = await pageFetch()(url.href, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'same-origin',
      signal: controller.signal,
    })
    const text = await response.text()
    let value: unknown
    try {
      value = JSON.parse(text)
    } catch {
      throw new Error(`unreadable answer (HTTP ${response.status})`)
    }
    if (response.status !== 200 || typeof value !== 'object' || value === null) {
      throw new Error(`request refused (HTTP ${response.status})`)
    }
    return value as T
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Ask the Host to delete one Session.
 * @param sessionId - Session to delete.
 * @returns the decoded Host answer.
 */
export function requestDelete(sessionId: string): Promise<DeleteAnswer> {
  const payload: DeleteRequest = { action: 'delete', sessionId }
  return requestHost<DeleteAnswer>(payload)
}

/**
 * Ask the Host which live Sessions are ghosts (their stored log is gone).
 * @returns the decoded Host answer.
 */
export function requestGhosts(): Promise<GhostsAnswer> {
  const payload: GhostsRequest = { action: 'ghosts' }
  return requestHost<GhostsAnswer>(payload, GHOST_REQUEST_TIMEOUT_MS)
}

/**
 * Ask the Host to re-broadcast removal for ghost ids the page still shows.
 * @param sessionIds - ids the page believes are ghosts.
 * @returns the decoded Host answer; the caller does not wait on it.
 */
export function requestSuppress(sessionIds: readonly string[]): Promise<SuppressAnswer> {
  const payload: SuppressRequest = { action: 'suppress', sessionIds }
  return requestHost<SuppressAnswer>(payload, GHOST_REQUEST_TIMEOUT_MS)
}
