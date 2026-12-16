/**
 * Wire contract shared by both halves of the plugin.
 *
 * The browser half posts one JSON body to the Host route and reads one JSON
 * answer. Request and answer shapes live here so the two halves cannot drift:
 * the Host handler is typed against them and the browser transport returns
 * them, narrowed by the `ok` discriminant.
 *
 * Domain refusals (busy, not found, unsupported layout, …) keep HTTP 200 and
 * report `ok: false`; only a malformed request is a 4xx.
 */

/** Exact Fetch route the Host registers and the browser posts to. */
export const DELETE_PATH = '/api/session-delete/delete'

/** Browser-relative form of {@link DELETE_PATH}; resolved against `document.baseURI`. */
export const DELETE_ROUTE = 'api/session-delete/delete'

/** Most Session ids one suppress request may name. */
export const MAX_SUPPRESS_IDS = 50

/** Every refusal reason the Host may report. */
export const FAILURE_REASONS = [
  'bad-request',
  'unsupported',
  'unreadable',
  'not-found',
  'busy',
  'archive-failed',
  'admission-failed',
  'unsupported-layout',
  'remove-failed',
  'internal',
] as const

/** A refusal reason; see {@link FAILURE_REASONS}. */
export type FailureReason = (typeof FAILURE_REASONS)[number]

/** A refused or failed operation. `activity` names the running work that blocked a delete. */
export interface Failure {
  readonly ok: false
  readonly reason: FailureReason
  readonly message?: string
  readonly activity?: string[]
}

/** A deleted Session: what was removed and whether an in-memory copy remains until restart. */
export interface DeleteSuccess {
  readonly ok: true
  readonly sessionId: string
  readonly removedPaths: string[]
  readonly projectionCacheCleared: boolean
  readonly pendingRestart: boolean
}

/** Live Sessions whose stored log no longer exists. */
export interface GhostsSuccess {
  readonly ok: true
  readonly ghosts: string[]
}

/** Ghost ids whose removal was broadcast again. */
export interface SuppressSuccess {
  readonly ok: true
  readonly suppressed: string[]
}

/** Answer to a delete request. */
export type DeleteAnswer = DeleteSuccess | Failure

/** Answer to a ghost query. */
export type GhostsAnswer = GhostsSuccess | Failure

/** Answer to a suppress request. */
export type SuppressAnswer = SuppressSuccess | Failure

/** Any answer the route may return. */
export type HostAnswer = DeleteAnswer | GhostsAnswer | SuppressAnswer

/** Request body for a delete (the default action when `action` is omitted). */
export interface DeleteRequest {
  readonly action?: 'delete'
  readonly sessionId: string
}

/** Request body for the ghost query. */
export interface GhostsRequest {
  readonly action: 'ghosts'
}

/** Request body for re-broadcasting removals for remembered ghosts. */
export interface SuppressRequest {
  readonly action: 'suppress'
  readonly sessionIds: readonly string[]
}

/** Every request body the route accepts. */
export type RequestBody = DeleteRequest | GhostsRequest | SuppressRequest
