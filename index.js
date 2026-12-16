/**
 * Host half: one authenticated route that deletes a stored Session together
 * with the local state derived from it, so the sidebar row and the files on
 * disk disappear in the same step.
 *
 * Written for the 0.3 Session stack: running work is admitted through the
 * `workspace/session-activity` seam the built-in Archive uses, a Session that
 * is still in memory is hidden with the archive mark until the app restarts,
 * and every delete broadcasts the Session-controller `api-session/removed`
 * event so no list keeps a row for a log that no longer exists.
 * @module @local/session-delete
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'

/** Exact Fetch route the browser half posts every request to. */
const DELETE_PATH = '/api/session-delete/delete'

/** A Session id as the store mints it (`session-<uuid>`); no separators or traversal. */
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/**
 * Canonical generation file names owned by one Session directory: every
 * released (and the current) JSONL root, compressed or not.
 */
const GENERATION_FILE = /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/

/** Headers for every answer, including the refusals the browser re-renders. */
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
}

/** Most Session ids one suppress request may name. */
const MAX_SUPPRESS_IDS = 50

/** How long after activation leftover reconciliation runs, so boot settles first. */
const RECONCILE_DELAY_MS = 8000

/**
 * Safety net for a ghost row that a later list refresh put back on a page whose
 * watcher missed it; the page's own watcher usually clears one immediately.
 */
const GHOST_RECHECK_MS = 120000

/** How old a live Session's last event must be before a missing log counts as a delete. */
const GHOST_MIN_AGE_MS = 120000

export const inject = ['connection']

/**
 * Live Sessions whose stored log this activation deleted. They stay in memory
 * until the app exits, so their rows must be kept out of every list; the set
 * also carries ghosts too young for the age heuristic below.
 */
const deletedGhosts = new Set()

/** The ghost rows last reported, so the periodic pass only logs an actual change. */
let lastGhostKey = ''

/**
 * Register the delete route on the shared, already-authenticated Fetch channel,
 * and schedule one reconciliation of leftovers from earlier deletes.
 * @param ctx - Host context carrying the Connection service.
 */
export function apply(ctx) {
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: DELETE_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => handleRequest(ctx, request),
    }),
    'session-delete: delete route',
  )
  // One line per activation, so a running install can be told apart from a
  // previous module generation while the plugin is being developed.
  ctx.logger.info('session-delete: delete route ready (0.3)')

  // A Session opened in an earlier run was deleted from disk, but its in-memory
  // copy (and any cache row rewritten on the way out) survives until this
  // start. Reconcile both once the app has finished booting, then keep a slow
  // watch on the live rows only: a later list refresh can bring a ghost row
  // back, and no Host event reports that its log disappeared.
  ctx.inject(['sessionPersistence'], (scoped) => {
    scoped.effect(() => {
      let stopped = false
      let timer
      const schedule = (delay, full) => {
        timer = setTimeout(() => {
          if (stopped) return
          void reconcileLeftovers(scoped, { orphans: full })
            .catch((error) => {
              scoped.logger.warn(`session-delete: leftover reconciliation failed: ${reasonOf(error)}`)
            })
            .finally(() => {
              if (!stopped) schedule(GHOST_RECHECK_MS, false)
            })
        }, delay)
      }
      schedule(RECONCILE_DELAY_MS, true)
      return () => {
        stopped = true
        clearTimeout(timer)
      }
    }, 'session-delete: leftover reconciliation')
  })
}

/**
 * Reconcile leftovers: drop rows of Sessions whose stored log no longer exists,
 * and on the full pass also drop orphan projection-cache records and stale
 * archive or pin marks.
 * @param ctx - scope holding `sessionPersistence`, plus the Session store and storage domain.
 * @param options - `orphans: false` limits the pass to live ghost rows.
 * @returns what the pass changed.
 */
async function reconcileLeftovers(ctx, { orphans = true } = {}) {
  const persistence = ctx.sessionPersistence
  const sessions = ctx.get('sessions')
  const registry = ctx.get('workspaceRegistry')
  const table = cacheTable(ctx)

  const ghosts = await ghostIds(ctx)
  for (const id of ghosts) {
    announceRemoval(ctx, id)
    await deleteCacheRow(ctx, table, id)
    await detachFromWorkspaces(ctx, id)
  }
  const ghostKey = [...ghosts].sort().join('\n')
  if (ghosts.length > 0 && ghostKey !== lastGhostKey) {
    ctx.logger.info(`session-delete: hiding ${String(ghosts.length)} deleted Session row(s) still held in memory`)
  }
  lastGhostKey = ghosts.length > 0 ? ghostKey : ''

  let orphanCount = 0
  let prunedArchived = 0
  let prunedPinned = 0
  if (orphans) {
    if (table !== undefined && typeof table.keys === 'function') {
      const live = new Set(sessions?.list?.().map(session => session.id) ?? [])
      let checked = 0
      for (const key of [...table.keys()]) {
        if (typeof key !== 'string' || live.has(key)) continue
        checked += 1
        if (checked > 500) break
        if (await storedSnapshot(persistence, key) !== undefined) continue
        if (await deleteCacheRow(ctx, table, key)) orphanCount += 1
        await detachFromWorkspaces(ctx, key)
      }
    }
    if (registry !== undefined) {
      const live = new Set(sessions?.list?.().map(session => session.id) ?? [])
      const archived = Array.isArray(registry.archivedSessionIds) ? registry.archivedSessionIds : []
      for (const id of archived) {
        if (typeof id !== 'string' || live.has(id)) continue
        if (await storedSnapshot(persistence, id) !== undefined) continue
        if (typeof registry.unarchiveSession !== 'function') break
        try {
          await registry.unarchiveSession(id)
          prunedArchived += 1
        } catch (error) {
          ctx.logger.warn(`session-delete: stale archive mark "${id}" was not removed: ${reasonOf(error)}`)
        }
        await detachFromWorkspaces(ctx, id)
      }
      const pinned = Array.isArray(registry.pinnedSessionIds) ? registry.pinnedSessionIds : []
      for (const id of pinned) {
        if (typeof id !== 'string' || live.has(id)) continue
        if (await storedSnapshot(persistence, id) !== undefined) continue
        if (typeof registry.unpinSession !== 'function') break
        try {
          await registry.unpinSession(id)
          prunedPinned += 1
        } catch (error) {
          ctx.logger.warn(`session-delete: stale pin mark "${id}" was not removed: ${reasonOf(error)}`)
        }
        await detachFromWorkspaces(ctx, id)
      }
    }
    if (orphanCount + prunedArchived + prunedPinned > 0) {
      ctx.logger.info(`session-delete: reconciled ${String(orphanCount)} orphan cache record(s), ${String(prunedArchived)} stale archive mark(s), ${String(prunedPinned)} stale pin mark(s)`)
    }
  }
  return { ghosts, orphans: orphanCount, prunedArchived, prunedPinned }
}

/**
 * List the live Sessions whose stored log no longer exists.
 * @param ctx - Host context.
 * @returns the ghost Session ids.
 */
async function ghostIds(ctx) {
  const persistence = ctx.get('sessionPersistence')
  const sessions = ctx.get('sessions')
  if (persistence === undefined || sessions === undefined || typeof sessions.list !== 'function') return []
  const live = sessions.list()
  const liveIds = new Set(live.map(session => session.id))
  for (const id of [...deletedGhosts]) if (!liveIds.has(id)) deletedGhosts.delete(id)
  const ids = []
  for (const session of live) {
    if (!isGhostCandidate(session)) continue
    if (await storedSnapshot(persistence, session.id) !== undefined) continue
    ids.push(session.id)
  }
  return ids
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
function isGhostCandidate(session) {
  if (deletedGhosts.has(session.id)) return true
  if (!(typeof session.seq === 'number' && session.seq > 0)) return false
  const last = lastEventTime(session)
  return last === undefined || Date.now() - last >= GHOST_MIN_AGE_MS
}

/**
 * Drop the rows of the named ghosts from every connected page. Only Sessions
 * that really are live ghosts qualify, so a stale or hostile id changes nothing.
 * @param ctx - Host context.
 * @param sessionIds - ids the page believes are ghosts.
 * @returns the ids whose removal was broadcast.
 */
async function suppressGhosts(ctx, sessionIds) {
  const persistence = ctx.get('sessionPersistence')
  const sessions = ctx.get('sessions')
  const suppressed = []
  if (persistence === undefined || sessions === undefined || typeof sessions.get !== 'function') {
    return { ok: true, suppressed }
  }
  for (const id of sessionIds) {
    if (typeof id !== 'string' || !SESSION_ID_PATTERN.test(id)) continue
    const session = sessions.get(id)
    if (session === undefined || !isGhostCandidate(session)) continue
    if (await storedSnapshot(persistence, id) !== undefined) continue
    deletedGhosts.add(id)
    announceRemoval(ctx, id)
    suppressed.push(id)
  }
  return { ok: true, suppressed }
}

/**
 * Read one stored snapshot, treating an unreadable backend as "still there".
 * @param persistence - Session persistence service.
 * @param sessionId - Session to look up.
 * @returns the snapshot, undefined when absent, or a sentinel when unreadable.
 */
async function storedSnapshot(persistence, sessionId) {
  try {
    return await persistence.stat(sessionId)
  } catch {
    return 'unreadable'
  }
}

/**
 * Read the time of a live Session's latest event.
 * @param session - live Session.
 * @returns the event time, or undefined when the log is empty or unreadable.
 */
function lastEventTime(session) {
  try {
    const seq = typeof session.seq === 'number' ? session.seq : 0
    if (seq <= 0 || typeof session.eventAt !== 'function') return undefined
    const event = session.eventAt(seq - 1)
    return typeof event?.time === 'number' ? event.time : undefined
  } catch {
    return undefined
  }
}

/**
 * Resolve the projection-cache table on the domain the cache service itself has open.
 * @param ctx - Host context.
 * @returns the `sessions` table handle, or undefined.
 */
function cacheTable(ctx) {
  const domain = ctx.get('storageDomain')?.get('session_projcache')
  return domain !== undefined && typeof domain.table === 'function'
    ? domain.table('sessions')
    : undefined
}

/**
 * Delete one projection-cache record.
 * @param ctx - Host context for logging.
 * @param table - cache table handle, when the domain is open.
 * @param sessionId - Session whose checkpoint row is dropped.
 * @returns whether a record was removed.
 */
async function deleteCacheRow(ctx, table, sessionId) {
  if (table === undefined) return false
  try {
    return await table.delete(sessionId) !== false
  } catch (error) {
    ctx.logger.warn(`session-delete: projection cache of "${sessionId}" was not removed: ${reasonOf(error)}`)
    return false
  }
}

/**
 * Remove the Session's accounting slot from every Workspace that still lists it.
 * A no-op for workspaces that do not account it.
 * @param ctx - Host context.
 * @param sessionId - Session leaving the Workspace surfaces.
 */
async function detachFromWorkspaces(ctx, sessionId) {
  const registry = ctx.get('workspaceRegistry')
  if (registry === undefined || typeof registry.list !== 'function') return
  for (const workspace of registry.list()) {
    if (workspace === null || typeof workspace !== 'object' || typeof workspace.detachSession !== 'function') continue
    try {
      await workspace.detachSession(sessionId)
    } catch (error) {
      ctx.logger.warn(`session-delete: workspace accounting of "${sessionId}" was not cleaned: ${reasonOf(error)}`)
    }
  }
}

/**
 * Decode one request and dispatch it: `delete` (default), `ghosts`, or `suppress`.
 * @param ctx - Host context owning the Session services.
 * @param request - buffered POST request.
 * @returns the answer; a domain refusal keeps status 200 and reports `ok: false`.
 */
async function handleRequest(ctx, request) {
  let body
  try {
    body = await request.json()
  } catch {
    return answer(400, { ok: false, reason: 'bad-request', message: 'the request body is not JSON' })
  }
  const fields = typeof body === 'object' && body !== null ? body : {}
  const action = typeof fields.action === 'string' ? fields.action : 'delete'
  try {
    if (action === 'delete') {
      const sessionId = fields.sessionId
      if (typeof sessionId !== 'string' || !SESSION_ID_PATTERN.test(sessionId)) {
        return answer(400, { ok: false, reason: 'bad-request', message: 'sessionId must be a Session id string' })
      }
      return answer(200, await deleteSession(ctx, sessionId))
    }
    if (action === 'ghosts') {
      return answer(200, { ok: true, ghosts: await ghostIds(ctx) })
    }
    if (action === 'suppress') {
      const ids = fields.sessionIds
      if (!Array.isArray(ids) || ids.length > MAX_SUPPRESS_IDS) {
        return answer(400, { ok: false, reason: 'bad-request', message: 'sessionIds must be an array of Session ids' })
      }
      return answer(200, await suppressGhosts(ctx, ids))
    }
    return answer(400, { ok: false, reason: 'bad-request', message: 'unknown action' })
  } catch (error) {
    ctx.logger.warn(`session-delete: ${action} failed: ${reasonOf(error)}`)
    return answer(200, { ok: false, reason: 'internal', message: reasonOf(error) })
  }
}

/**
 * Delete one Session.
 *
 * Opening a Session in this process keeps its Agent in memory for the rest of
 * the run and no Host API releases it, so a merely retained Session is not
 * "in use" and must stay deletable. Running work is the real hazard, and the
 * `workspace/session-activity` waterfall is the authority on it: it asks every
 * provider (turn, subagents, jobs, scheduled reminders) and any non-empty answer
 * refuses the delete before anything changes. A Session that is still in memory
 * is archived as well, which hides its row and stops any later model step.
 *
 * The log is the source of truth for the list, so removing its storage is what
 * makes the row disappear for good; the projection cache, the Workspace
 * accounting slot, and stale archive or pin marks go with it. Every successful
 * delete broadcasts the Session-controller removal event, which takes the row
 * out of every connected page without another list round trip. The one shadow
 * left behind is the Agent of a Session that was opened during this run: it is
 * cleared when the app restarts, and the page keeps its row hidden until then.
 * @param ctx - Host context.
 * @param sessionId - stored Session to delete.
 * @returns the outcome, with the paths that were removed.
 */
async function deleteSession(ctx, sessionId) {
  const persistence = ctx.get('sessionPersistence')
  if (persistence === undefined) {
    return { ok: false, reason: 'unsupported', message: 'this deployment mounts no Session persistence' }
  }
  const registry = ctx.get('workspaceRegistry')
  const live = ctx.get('sessions')?.get(sessionId) !== undefined
    || ctx.get('agents')?.get(sessionId) !== undefined

  let snapshot
  try {
    snapshot = await persistence.stat(sessionId)
  } catch (error) {
    return { ok: false, reason: 'unreadable', message: `the stored Session could not be read: ${reasonOf(error)}` }
  }
  if (snapshot === undefined && !live) {
    return { ok: false, reason: 'not-found', message: 'no stored Session has that id' }
  }

  // Running-work admission: the same seam the built-in Archive asks.
  let archivedNow = false
  if (live) {
    if (registry !== undefined && typeof registry.archiveSession === 'function') {
      const wasArchived = Array.isArray(registry.archivedSessionIds)
        && registry.archivedSessionIds.includes(sessionId)
      try {
        await registry.archiveSession(sessionId)
        archivedNow = !wasArchived
      } catch (error) {
        if (error?.name === 'WorkspaceActiveSessionError') {
          const families = activityFamilies(error)
          ctx.logger.info(`session-delete: refused "${sessionId}": still active (${families.join(', ') || 'work'})`)
          return { ok: false, reason: 'busy', activity: families }
        }
        if (error?.name !== 'WorkspaceUnknownSessionError') {
          ctx.logger.warn(`session-delete: archiving "${sessionId}" failed: ${reasonOf(error)}`)
          return { ok: false, reason: 'archive-failed', message: reasonOf(error) }
        }
        // The registry does not know this id at all; the stored log decides.
      }
    }
  } else {
    let activity
    try {
      activity = await ctx.waterfall('workspace/session-activity', { sessionId }, () => Promise.resolve([]))
    } catch (error) {
      ctx.logger.warn(`session-delete: activity admission for "${sessionId}" failed: ${reasonOf(error)}`)
      return { ok: false, reason: 'admission-failed', message: reasonOf(error) }
    }
    const families = activityFamilies(activity)
    if (families.length > 0) {
      ctx.logger.info(`session-delete: refused "${sessionId}": still active (${families.join(', ') || 'work'})`)
      return { ok: false, reason: 'busy', activity: families }
    }
  }

  /** Undo the archive mark this call added, so a failed delete leaves no trace. */
  const rollbackArchive = async () => {
    if (!archivedNow || registry === undefined || typeof registry.unarchiveSession !== 'function') return
    try {
      await registry.unarchiveSession(sessionId)
    } catch (error) {
      ctx.logger.warn(`session-delete: archive rollback failed for "${sessionId}": ${reasonOf(error)}`)
    }
  }

  // A retained Session with no stored log yet (a blank draft): nothing to remove on disk.
  if (snapshot === undefined) {
    if (live) deletedGhosts.add(sessionId)
    announceRemoval(ctx, sessionId)
    ctx.logger.info(`session-delete: "${sessionId}" has no stored log; hid the live copy only`)
    return { ok: true, sessionId, removedPaths: [], projectionCacheCleared: false, pendingRestart: live }
  }

  const locationPath = snapshot.location?.path
  if (typeof locationPath !== 'string') {
    await rollbackArchive()
    return {
      ok: false,
      reason: 'unsupported-layout',
      message: 'the stored Session has no file location this plugin can remove',
    }
  }

  let removal
  try {
    removal = await removeGenerations(ctx, locationPath)
  } catch (error) {
    await rollbackArchive()
    return { ok: false, reason: 'remove-failed', message: reasonOf(error) }
  }
  if (removal.remaining.length > 0) {
    await rollbackArchive()
    ctx.logger.warn(`session-delete: "${sessionId}" still has generation file(s): ${removal.remaining.join(', ')}`)
    return {
      ok: false,
      reason: 'remove-failed',
      message: `the stored Session file is still present: ${removal.remaining.join(', ')}`,
    }
  }
  if (removal.leftovers.length > 0) {
    ctx.logger.warn(`session-delete: "${sessionId}" directory kept foreign file(s): ${removal.leftovers.join(', ')}`)
  }

  const projectionCacheCleared = await clearProjectionCache(ctx, sessionId)
  await detachFromWorkspaces(ctx, sessionId)

  if (!live && registry !== undefined) {
    // The log is gone; any archive or pin mark still naming this id is stale.
    if (archivedNow && typeof registry.unarchiveSession === 'function') {
      try {
        await registry.unarchiveSession(sessionId)
      } catch (error) {
        ctx.logger.warn(`session-delete: unarchive follow-up failed for "${sessionId}": ${reasonOf(error)}`)
      }
    } else if (Array.isArray(registry.archivedSessionIds)
      && registry.archivedSessionIds.includes(sessionId)
      && typeof registry.unarchiveSession === 'function') {
      try {
        await registry.unarchiveSession(sessionId)
      } catch (error) {
        ctx.logger.warn(`session-delete: stale archive mark of "${sessionId}" was not removed: ${reasonOf(error)}`)
      }
    }
    if (Array.isArray(registry.pinnedSessionIds)
      && registry.pinnedSessionIds.includes(sessionId)
      && typeof registry.unpinSession === 'function') {
      try {
        await registry.unpinSession(sessionId)
      } catch (error) {
        ctx.logger.warn(`session-delete: stale pin mark of "${sessionId}" was not removed: ${reasonOf(error)}`)
      }
    }
  }
  if (live) deletedGhosts.add(sessionId)

  // Take the row away exactly the way a disposed Session does.
  announceRemoval(ctx, sessionId)
  ctx.logger.info(`session-delete: removed "${sessionId}" (${String(removal.removed.length)} file(s)${live ? ', live copy stays until restart' : ''})`)
  return {
    ok: true,
    sessionId,
    removedPaths: removal.removed,
    projectionCacheCleared,
    pendingRestart: live,
  }
}

/**
 * Broadcast the Session-controller removal event so every connected page drops
 * the row from its Session list.
 * @param ctx - Host context.
 * @param sessionId - Session whose row must leave the lists.
 */
function announceRemoval(ctx, sessionId) {
  try {
    ctx.emit('api-session/removed', sessionId)
  } catch (error) {
    ctx.logger.warn(`session-delete: removal broadcast failed for "${sessionId}": ${reasonOf(error)}`)
  }
}

/**
 * Read the activity family keys from an archive refusal or an activity list.
 * @param source - `WorkspaceActiveSessionError` or the waterfall's activity array.
 * @returns the family keys, best effort.
 */
function activityFamilies(source) {
  const activity = Array.isArray(source) ? source : source?.activity
  if (!Array.isArray(activity)) return []
  const families = []
  for (const entry of activity) {
    if (entry !== null && typeof entry === 'object' && typeof entry.kind === 'string') families.push(entry.kind)
  }
  return families
}

/**
 * Remove every canonical generation in the Session's own directory, then the
 * directory itself when nothing else is left in it. Only names this backend
 * owns are deleted, and the directory is never removed recursively.
 * @param ctx - Host context for logging.
 * @param locationPath - absolute path `sessionPersistence.stat` selected.
 * @returns removed paths, generations that survived, and foreign files left in place.
 */
async function removeGenerations(ctx, locationPath) {
  const directory = path.dirname(locationPath)
  let names
  try {
    names = await fs.readdir(directory)
  } catch (error) {
    if (error?.code === 'ENOENT') return { removed: [], remaining: [], leftovers: [] }
    throw error
  }
  const removed = []
  const remaining = []
  const leftovers = names.filter(name => !GENERATION_FILE.test(name))
  // Delete the selected (current) generation last: an error while removing an
  // older generation then leaves the readable log intact.
  const current = path.basename(locationPath)
  const generations = names.filter(name => GENERATION_FILE.test(name)).sort((left, right) => {
    const leftCurrent = left === current ? 1 : 0
    const rightCurrent = right === current ? 1 : 0
    return leftCurrent - rightCurrent || left.localeCompare(right)
  })
  for (let index = 0; index < generations.length; index += 1) {
    const name = generations[index]
    const file = path.join(directory, name)
    try {
      await fs.rm(file, { force: true })
      removed.push(file)
    } catch (error) {
      remaining.push(...generations.slice(index))
      ctx.logger.warn(`session-delete: could not remove "${file}": ${reasonOf(error)}`)
      break
    }
  }
  if (remaining.length === 0) {
    try {
      await fs.rmdir(directory)
    } catch {
      // Still holds files this plugin does not own, or the directory is gone.
    }
    // A writer may have materialized a generation again while this ran; report
    // it instead of claiming success.
    let after = []
    try {
      after = await fs.readdir(directory)
    } catch {
      after = []
    }
    for (const name of after) {
      if (GENERATION_FILE.test(name)) remaining.push(name)
    }
  }
  return { removed, remaining, leftovers }
}

/**
 * Delete the Session's persisted projection checkpoint through the live domain
 * instance the cache service itself uses, so memory and disk agree.
 * @param ctx - Host context.
 * @param sessionId - Session whose checkpoint row is dropped.
 * @returns whether the record was removed.
 */
async function clearProjectionCache(ctx, sessionId) {
  return deleteCacheRow(ctx, cacheTable(ctx), sessionId)
}

/**
 * Build one JSON response.
 * @param status - HTTP status.
 * @param body - JSON-serializable answer.
 * @returns the response.
 */
function answer(status, body) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

/**
 * Render one thrown value as a message.
 * @param error - thrown value.
 * @returns its message.
 */
function reasonOf(error) {
  return error instanceof Error ? error.message : String(error)
}

// Exported for this package's own tests only; not part of the plugin contract.
export { reconcileLeftovers }
