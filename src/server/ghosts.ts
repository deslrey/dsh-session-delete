/**
 * Ghost Sessions: live Sessions whose stored log no longer exists.
 *
 * DSH keeps the Agent of any Session opened in this run until the app exits,
 * and the Session list unions live Sessions with stored ones. Deleting the log
 * of a live Session therefore leaves its row able to reappear on a later list
 * refresh. The Host remembers what it deleted in this run and can recognise an
 * older ghost from its last event, then hides the row again.
 */
import { isSessionId } from '../shared/session-id.js'
import {
  getSessionPersistence,
  getSessions,
  type HostContextLike,
  type SessionLike,
} from './ports.js'
import { announceRemoval, hasStoredSnapshot } from './runtime.js'

/** How old a live Session's last event must be before a missing log counts as a delete. */
export const GHOST_MIN_AGE_MS = 120_000

/**
 * Live Sessions whose stored log this activation deleted. They stay in memory
 * until the app exits, so their rows must be kept out of every list; the set
 * also carries ghosts too young for the age heuristic.
 */
const deletedGhosts = new Set<string>()

/**
 * Remember a Session whose log this activation deleted while it is still live.
 * @param sessionId - deleted Session.
 */
export function rememberGhost(sessionId: string): void {
  deletedGhosts.add(sessionId)
}

/**
 * Whether a live Session may be a ghost: it was deleted by this plugin during
 * this run, or it has events and a quiet old latest event.
 *
 * A live Session with events always materialized a log, so a missing one means
 * it was deleted underneath this run. A blank Session legitimately has no file
 * yet, and a Session whose first append is still in flight looks the same for a
 * moment, so the heuristic requires a quiet old event first.
 * @param session - live Session.
 * @returns whether it is a ghost candidate.
 */
export function isGhostCandidate(session: SessionLike): boolean {
  if (deletedGhosts.has(session.id)) return true
  if (!(typeof session.seq === 'number' && session.seq > 0)) return false
  const last = lastEventTime(session)
  return last === undefined || Date.now() - last >= GHOST_MIN_AGE_MS
}

/**
 * List the live Sessions whose stored log no longer exists.
 * @param host - Host context.
 * @returns the ghost Session ids.
 */
export async function ghostIds(host: HostContextLike): Promise<string[]> {
  const persistence = getSessionPersistence(host)
  const sessions = getSessions(host)
  if (persistence === undefined || sessions === undefined || typeof sessions.list !== 'function') return []
  const live = sessions.list()
  const liveIds = new Set(live.map((session) => session.id))
  for (const id of [...deletedGhosts]) if (!liveIds.has(id)) deletedGhosts.delete(id)
  const ids: string[] = []
  for (const session of live) {
    if (!isGhostCandidate(session)) continue
    if (await hasStoredSnapshot(persistence, session.id)) continue
    ids.push(session.id)
  }
  return ids
}

/**
 * Drop the rows of the named ghosts from every connected page. Only Sessions
 * that really are live ghosts qualify, so a stale or hostile id changes nothing.
 * @param host - Host context.
 * @param sessionIds - ids the page believes are ghosts.
 * @returns the ids whose removal was broadcast.
 */
export async function suppressGhosts(host: HostContextLike, sessionIds: readonly unknown[]): Promise<{ readonly ok: true; readonly suppressed: string[] }> {
  const persistence = getSessionPersistence(host)
  const sessions = getSessions(host)
  const suppressed: string[] = []
  if (persistence === undefined || sessions === undefined || typeof sessions.get !== 'function') {
    return { ok: true, suppressed }
  }
  for (const id of sessionIds) {
    if (!isSessionId(id)) continue
    const session = sessions.get(id)
    if (session === undefined || !isGhostCandidate(session)) continue
    if (await hasStoredSnapshot(persistence, id)) continue
    deletedGhosts.add(id)
    announceRemoval(host, id)
    suppressed.push(id)
  }
  return { ok: true, suppressed }
}

/**
 * Read the time of a live Session's latest event.
 * @param session - live Session.
 * @returns the event time, or undefined when the log is empty or unreadable.
 */
function lastEventTime(session: SessionLike): number | undefined {
  try {
    const seq = typeof session.seq === 'number' ? session.seq : 0
    if (seq <= 0 || typeof session.eventAt !== 'function') return undefined
    const event = session.eventAt(seq - 1)
    return typeof event?.time === 'number' ? event.time : undefined
  } catch {
    return undefined
  }
}
