/**
 * Delete one Session: its stored log, projection cache, Workspace accounting
 * slot, and stale pin or archive marks, and broadcast the removal so every
 * list drops the row in the same step.
 *
 * Written for the 0.3 Session stack: running work is admitted through the
 * `workspace/session-activity` seam the built-in Archive uses, and a Session
 * that is still in memory is archived so its row is hidden and it can run no
 * further step. Merely having opened a Session earlier does not block it: DSH
 * keeps that Agent until restart and no Host API releases it.
 */
import type { DeleteAnswer } from '../shared/protocol.js'
import { errorName, reasonOf } from './errors.js'
import { removeGenerations, type RemovalResult } from './fs.js'
import { rememberGhost } from './ghosts.js'
import { findLiveSession, getSessionPersistence, getWorkspaceRegistry } from './ports.js'
import type { HostContextLike, SessionSnapshotLike } from './ports.js'
import { activityFamilies, announceRemoval, clearProjectionCache, detachFromWorkspaces } from './runtime.js'

/**
 * Delete one Session.
 *
 * The log is the source of truth for the list, so removing its storage is what
 * makes the row disappear for good; the projection cache, the Workspace
 * accounting slot, and stale archive or pin marks go with it. Every successful
 * delete broadcasts the Session-controller removal event, which takes the row
 * out of every connected page without another list round trip. The one shadow
 * left behind is the Agent of a Session that was opened during this run: it is
 * cleared when the app restarts, and the page keeps its row hidden until then.
 * @param host - Host context.
 * @param sessionId - stored Session to delete.
 * @returns the outcome, with the paths that were removed.
 */
export async function deleteSession(host: HostContextLike, sessionId: string): Promise<DeleteAnswer> {
  const persistence = getSessionPersistence(host)
  if (persistence === undefined) {
    return { ok: false, reason: 'unsupported', message: 'this deployment mounts no Session persistence' }
  }
  const registry = getWorkspaceRegistry(host)
  const live = findLiveSession(host, sessionId)

  let snapshot: SessionSnapshotLike | undefined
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
      const wasArchived = Array.isArray(registry.archivedSessionIds) && registry.archivedSessionIds.includes(sessionId)
      try {
        await registry.archiveSession(sessionId)
        archivedNow = !wasArchived
      } catch (error) {
        const name = errorName(error)
        if (name === 'WorkspaceActiveSessionError') {
          const families = activityFamilies(error)
          host.logger.info(`session-delete: refused "${sessionId}": still active (${families.join(', ') || 'work'})`)
          return { ok: false, reason: 'busy', activity: families }
        }
        if (name !== 'WorkspaceUnknownSessionError') {
          host.logger.warn(`session-delete: archiving "${sessionId}" failed: ${reasonOf(error)}`)
          return { ok: false, reason: 'archive-failed', message: reasonOf(error) }
        }
        // The registry does not know this id at all; the stored log decides.
      }
    }
  } else {
    let activity: unknown
    try {
      activity = await host.waterfall('workspace/session-activity', { sessionId }, () => Promise.resolve([]))
    } catch (error) {
      host.logger.warn(`session-delete: activity admission for "${sessionId}" failed: ${reasonOf(error)}`)
      return { ok: false, reason: 'admission-failed', message: reasonOf(error) }
    }
    const families = activityFamilies(activity)
    if (families.length > 0) {
      host.logger.info(`session-delete: refused "${sessionId}": still active (${families.join(', ') || 'work'})`)
      return { ok: false, reason: 'busy', activity: families }
    }
  }

  /** Undo the archive mark this call added, so a failed delete leaves no trace. */
  const rollbackArchive = async (): Promise<void> => {
    if (!archivedNow || registry === undefined || typeof registry.unarchiveSession !== 'function') return
    try {
      await registry.unarchiveSession(sessionId)
    } catch (error) {
      host.logger.warn(`session-delete: archive rollback failed for "${sessionId}": ${reasonOf(error)}`)
    }
  }

  // A retained Session with no stored log yet (a blank draft): nothing to remove on disk.
  if (snapshot === undefined) {
    rememberGhost(sessionId)
    announceRemoval(host, sessionId)
    host.logger.info(`session-delete: "${sessionId}" has no stored log; hid the live copy only`)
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

  let removal: RemovalResult
  try {
    removal = await removeGenerations(host, locationPath)
  } catch (error) {
    await rollbackArchive()
    return { ok: false, reason: 'remove-failed', message: reasonOf(error) }
  }
  if (removal.remaining.length > 0) {
    await rollbackArchive()
    host.logger.warn(`session-delete: "${sessionId}" still has generation file(s): ${removal.remaining.join(', ')}`)
    return {
      ok: false,
      reason: 'remove-failed',
      message: `the stored Session file is still present: ${removal.remaining.join(', ')}`,
    }
  }
  if (removal.leftovers.length > 0) {
    host.logger.warn(`session-delete: "${sessionId}" directory kept foreign file(s): ${removal.leftovers.join(', ')}`)
  }

  const projectionCacheCleared = await clearProjectionCache(host, sessionId)
  await detachFromWorkspaces(host, sessionId)

  if (!live && registry !== undefined) {
    // The log is gone; any archive or pin mark still naming this id is stale.
    if (archivedNow && typeof registry.unarchiveSession === 'function') {
      try {
        await registry.unarchiveSession(sessionId)
      } catch (error) {
        host.logger.warn(`session-delete: unarchive follow-up failed for "${sessionId}": ${reasonOf(error)}`)
      }
    } else if (
      Array.isArray(registry.archivedSessionIds)
      && registry.archivedSessionIds.includes(sessionId)
      && typeof registry.unarchiveSession === 'function'
    ) {
      try {
        await registry.unarchiveSession(sessionId)
      } catch (error) {
        host.logger.warn(`session-delete: stale archive mark of "${sessionId}" was not removed: ${reasonOf(error)}`)
      }
    }
    if (
      Array.isArray(registry.pinnedSessionIds)
      && registry.pinnedSessionIds.includes(sessionId)
      && typeof registry.unpinSession === 'function'
    ) {
      try {
        await registry.unpinSession(sessionId)
      } catch (error) {
        host.logger.warn(`session-delete: stale pin mark of "${sessionId}" was not removed: ${reasonOf(error)}`)
      }
    }
  }
  if (live) rememberGhost(sessionId)

  // Take the row away exactly the way a disposed Session does.
  announceRemoval(host, sessionId)
  host.logger.info(`session-delete: removed "${sessionId}" (${String(removal.removed.length)} file(s)${live ? ', live copy stays until restart' : ''})`)
  return {
    ok: true,
    sessionId,
    removedPaths: removal.removed,
    projectionCacheCleared,
    pendingRestart: live,
  }
}
