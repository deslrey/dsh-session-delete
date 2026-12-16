/**
 * Runtime helpers over the Host services: removal broadcasts, activity
 * admission, projection-cache rows, Workspace accounting, and snapshot checks.
 * Each helper is a no-op or a refusal when the optional service is absent;
 * none of them deletes anything on its own except the cache row it names.
 */
import { reasonOf } from './errors.js'
import {
  getSessionPersistence,
  getStorageDomain,
  getWorkspaceRegistry,
  isRecord,
  type CacheTableLike,
  type HostContextLike,
  type SessionPersistenceLike,
  type WorkspaceRegistryLike,
} from './ports.js'

/**
 * Broadcast the Session-controller removal event so every connected page drops
 * the row from its Session list; the built-in controller emits the same event
 * when a Session is disposed.
 * @param host - Host context.
 * @param sessionId - Session whose row must leave the lists.
 */
export function announceRemoval(host: HostContextLike, sessionId: string): void {
  try {
    host.emit('api-session/removed', sessionId)
  } catch (error) {
    host.logger.warn(`session-delete: removal broadcast failed for "${sessionId}": ${reasonOf(error)}`)
  }
}

/**
 * Read the activity family keys from an archive refusal or an activity list.
 * @param source - a `WorkspaceActiveSessionError`, or the waterfall's activity array.
 * @returns the family keys, best effort.
 */
export function activityFamilies(source: unknown): string[] {
  const activity = Array.isArray(source) ? source : isRecord(source) ? source.activity : undefined
  if (!Array.isArray(activity)) return []
  const families: string[] = []
  for (const entry of activity) {
    if (isRecord(entry) && typeof entry.kind === 'string') families.push(entry.kind)
  }
  return families
}

/**
 * Whether the stored log still exists. An unreadable backend counts as "still
 * there", so a transient read error never turns a real Session into a ghost.
 * @param persistence - Session persistence service.
 * @param sessionId - Session to look up.
 * @returns true when a snapshot exists or the backend could not be read.
 */
export async function hasStoredSnapshot(persistence: SessionPersistenceLike, sessionId: string): Promise<boolean> {
  try {
    return (await persistence.stat(sessionId)) !== undefined
  } catch {
    return true
  }
}

/**
 * Resolve the projection-cache table on the domain instance the cache service
 * itself has open.
 * @param host - Host context.
 * @returns the `sessions` table handle, or undefined when the domain is absent.
 */
export function getCacheTable(host: HostContextLike): CacheTableLike | undefined {
  const domain = getStorageDomain(host)?.get('session_projcache')
  if (!isRecord(domain) || typeof domain.table !== 'function') return undefined
  const table = (domain as unknown as { table(name: string): unknown }).table('sessions')
  return isRecord(table) && typeof table.delete === 'function' && typeof table.keys === 'function'
    ? (table as unknown as CacheTableLike)
    : undefined
}

/**
 * Delete one projection-cache record.
 * @param host - Host context for logging.
 * @param table - cache table handle, when the domain is open.
 * @param sessionId - Session whose checkpoint row is dropped.
 * @returns whether a record was removed.
 */
export async function deleteCacheRow(host: HostContextLike, table: CacheTableLike | undefined, sessionId: string): Promise<boolean> {
  if (table === undefined) return false
  try {
    return (await table.delete(sessionId)) !== false
  } catch (error) {
    host.logger.warn(`session-delete: projection cache of "${sessionId}" was not removed: ${reasonOf(error)}`)
    return false
  }
}

/**
 * Drop the Session's persisted projection checkpoint through the live domain
 * instance the cache service itself uses, so memory and disk agree.
 * @param host - Host context.
 * @param sessionId - Session whose checkpoint row is dropped.
 * @returns whether the record was removed.
 */
export async function clearProjectionCache(host: HostContextLike, sessionId: string): Promise<boolean> {
  return deleteCacheRow(host, getCacheTable(host), sessionId)
}

/**
 * Remove the Session's accounting slot from every Workspace that still lists
 * it. A no-op for Workspaces that do not account it, and best effort per
 * Workspace: one failure does not stop the others.
 * @param host - Host context.
 * @param sessionId - Session leaving the Workspace surfaces.
 */
export async function detachFromWorkspaces(host: HostContextLike, sessionId: string): Promise<void> {
  const registry: WorkspaceRegistryLike | undefined = getWorkspaceRegistry(host)
  if (registry === undefined) return
  for (const workspace of registry.list()) {
    if (!isRecord(workspace) || typeof workspace.detachSession !== 'function') continue
    try {
      await workspace.detachSession(sessionId)
    } catch (error) {
      host.logger.warn(`session-delete: workspace accounting of "${sessionId}" was not cleaned: ${reasonOf(error)}`)
    }
  }
}

/** Re-exported so ghost and reconciliation code can resolve snapshots without importing ports again. */
export { getSessionPersistence }
