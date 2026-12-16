/**
 * The route's request decoder and dispatcher: `delete` (the default action),
 * `ghosts`, or `suppress`.
 *
 * Every answer is JSON. A malformed request is a 400; a domain refusal keeps
 * HTTP 200 and reports `ok: false`, because the request itself was fine. An
 * unexpected failure is logged and reported as `internal` without leaking a
 * stack, and the phrase "bad-request" is never a runtime failure.
 */
import { MAX_SUPPRESS_IDS, type HostAnswer } from '../shared/protocol.js'
import { isSessionId } from '../shared/session-id.js'
import { deleteSession } from './delete.js'
import { reasonOf } from './errors.js'
import { ghostIds, suppressGhosts } from './ghosts.js'
import { isRecord, type HostContextLike } from './ports.js'

/** Headers for every answer, including the refusals the browser re-renders. */
const JSON_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
}

/**
 * Build one JSON response.
 * @param status - HTTP status.
 * @param body - JSON-serializable answer.
 * @returns the response.
 */
function answer(status: number, body: HostAnswer): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

/**
 * Decode one request and dispatch it.
 * @param host - Host context owning the Session services.
 * @param request - buffered POST request.
 * @returns the answer; a domain refusal keeps status 200 and reports `ok: false`.
 */
export async function handleRequest(host: HostContextLike, request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return answer(400, { ok: false, reason: 'bad-request', message: 'the request body is not JSON' })
  }
  const fields: Record<string, unknown> = isRecord(body) ? body : {}
  const action = typeof fields.action === 'string' ? fields.action : 'delete'
  try {
    if (action === 'delete') {
      const sessionId = fields.sessionId
      if (!isSessionId(sessionId)) {
        return answer(400, { ok: false, reason: 'bad-request', message: 'sessionId must be a Session id string' })
      }
      return answer(200, await deleteSession(host, sessionId))
    }
    if (action === 'ghosts') {
      return answer(200, { ok: true, ghosts: await ghostIds(host) })
    }
    if (action === 'suppress') {
      const ids = fields.sessionIds
      if (!Array.isArray(ids) || ids.length > MAX_SUPPRESS_IDS) {
        return answer(400, { ok: false, reason: 'bad-request', message: 'sessionIds must be an array of Session ids' })
      }
      return answer(200, await suppressGhosts(host, ids))
    }
    return answer(400, { ok: false, reason: 'bad-request', message: 'unknown action' })
  } catch (error) {
    host.logger.warn(`session-delete: ${action} failed: ${reasonOf(error)}`)
    return answer(200, { ok: false, reason: 'internal', message: reasonOf(error) })
  }
}
