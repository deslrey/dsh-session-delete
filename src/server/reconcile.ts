/**
 * Reconcile leftovers from earlier deletes and from Sessions whose in-memory
 * copy outlived its log: ghost rows, orphan projection-cache records, stale
 * archive or pin marks, and Workspace accounting slots.
 *
 * The full pass runs once shortly after activation; a light pass (live ghost
 * rows only) runs afterwards, because a later list refresh can bring a ghost
 * row back and no Host event reports that a log vanished. Logging is limited
 * to actual changes so the periodic pass stays quiet.
 */
import { reasonOf } from './errors.js'
import { ghostIds } from './ghosts.js'
import {
  getSessionPersistence,
  getSessions,
  getWorkspaceRegistry,
  type HostContextLike,
} from './ports.js'
import { announceRemoval, deleteCacheRow, detachFromWorkspaces, getCacheTable, hasStoredSnapshot } from './runtime.js'

/** Options of one reconciliation pass. */
export interface ReconcileOptions {
  /** Drop orphan cache records and stale marks too; `false` limits the pass to live ghosts. */
  readonly orphans?: boolean
}

/** What one pass changed. */
export interface ReconcileSummary {
  /** Ghost rows whose removal was broadcast. */
  ghosts: string[]
  /** Orphan projection-cache records removed. */
  orphans: number
  /** Stale archive marks removed. */
  prunedArchived: number
  /** Stale pin marks removed. */
  prunedPinned: number
}

/** The ghost rows last reported, so the periodic pass only logs an actual change. */
let lastGhostKey = ''

/**
 * The ids of live Sessions currently in memory.
 * @param host - Host context.
 * @returns the live Session ids.
 */
function liveSessionIds(host: HostContextLike): Set<string> {
  const sessions = getSessions(host)
  const live = new Set<string>()
  if (sessions !== undefined && typeof sessions.list === 'function') {
    for (const session of sessions.list()) live.add(session.id)
  }
  return live
}

/**
 * Reconcile leftovers: drop rows of Sessions whose stored log no longer exists,
 * and on the full pass also drop orphan projection-cache records and stale
 * archive or pin marks.
 * @param host - scope holding `sessionPersistence`, plus the Session store and storage domain.
 * @param options - `orphans: false` limits the pass to live ghost rows.
 * @returns what the pass changed.
 */
export async function reconcileLeftovers(host: HostContextLike, { orphans = true }: ReconcileOptions = {}): Promise<ReconcileSummary> {
  const persistence = getSessionPersistence(host)
  const registry = getWorkspaceRegistry(host)
  const table = getCacheTable(host)

  const ghosts = await ghostIds(host)
  for (const id of ghosts) {
    announceRemoval(host, id)
    await deleteCacheRow(host, table, id)
    await detachFromWorkspaces(host, id)
  }
  const ghostKey = [...ghosts].sort().join('\n')
  if (ghosts.length > 0 && ghostKey !== lastGhostKey) {
    host.logger.info(`session-delete: hiding ${String(ghosts.length)} deleted Session row(s) still held in memory`)
  }
  lastGhostKey = ghosts.length > 0 ? ghostKey : ''

  let orphanCount = 0
  let prunedArchived = 0
  let prunedPinned = 0
  if (orphans) {
    const live = liveSessionIds(host)
    if (table !== undefined && typeof table.keys === 'function' && persistence !== undefined) {
      let checked = 0
      for (const key of [...table.keys()]) {
        if (typeof key !== 'string' || live.has(key)) continue
        checked += 1
        if (checked > 500) break
        if (await hasStoredSnapshot(persistence, key)) continue
        if (await deleteCacheRow(host, table, key)) orphanCount += 1
        await detachFromWorkspaces(host, key)
      }
    }
    if (registry !== undefined && persistence !== undefined) {
      const archived = Array.isArray(registry.archivedSessionIds) ? registry.archivedSessionIds : []
      for (const id of archived) {
        if (typeof id !== 'string' || live.has(id)) continue
        if (await hasStoredSnapshot(persistence, id)) continue
        if (typeof registry.unarchiveSession !== 'function') break
        try {
          await registry.unarchiveSession(id)
          prunedArchived += 1
        } catch (error) {
          host.logger.warn(`session-delete: stale archive mark "${id}" was not removed: ${reasonOf(error)}`)
        }
        await detachFromWorkspaces(host, id)
      }
      const pinned = Array.isArray(registry.pinnedSessionIds) ? registry.pinnedSessionIds : []
      for (const id of pinned) {
        if (typeof id !== 'string' || live.has(id)) continue
        if (await hasStoredSnapshot(persistence, id)) continue
        if (typeof registry.unpinSession !== 'function') break
        try {
          await registry.unpinSession(id)
          prunedPinned += 1
        } catch (error) {
          host.logger.warn(`session-delete: stale pin mark "${id}" was not removed: ${reasonOf(error)}`)
        }
        await detachFromWorkspaces(host, id)
      }
    }
    if (orphanCount + prunedArchived + prunedPinned > 0) {
      host.logger.info(`session-delete: reconciled ${String(orphanCount)} orphan cache record(s), ${String(prunedArchived)} stale archive mark(s), ${String(prunedPinned)} stale pin mark(s)`)
    }
  }
  return { ghosts, orphans: orphanCount, prunedArchived, prunedPinned }
}
