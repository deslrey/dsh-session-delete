/**
 * Watcher for rows of deleted-but-still-in-memory Sessions.
 *
 * The Host broadcasts `api-session/removed`, and the page's Session catalog
 * normally drops the row. A later list refresh can bring it back (the catalog
 * unions live Sessions with stored ones, and the Agent of a Session opened in
 * this run survives until exit). This watcher asks the Host which live Sessions
 * are ghosts once on mount, then re-suppresses a remembered ghost whenever the
 * catalog shows it again; the Host verifies every id before broadcasting, so a
 * stale entry changes nothing.
 */
import type { ClientSessionsService, SessionsListState } from './context.js'
import { requestGhosts, requestSuppress } from './transport.js'

/**
 * Session ids whose stored log this page deleted while their Agent stayed in
 * memory. Their rows must stay out of the list until the app restarts.
 */
export const knownGhosts = new Set<string>()

/**
 * Subscribe to the Session catalog and keep remembered ghosts out of it.
 * @param sessions - Client Session service; absent on a page without a catalog.
 * @returns a cleanup function, or undefined when there is nothing to watch.
 */
export function installGhostWatcher(sessions: ClientSessionsService | undefined): (() => void) | undefined {
  const list = sessions?.list
  if (list === undefined || typeof list.getSnapshot !== 'function' || typeof list.subscribe !== 'function') {
    return undefined
  }
  let disposed = false
  const inFlight = new Set<string>()

  const suppressPresent = (): void => {
    if (disposed) return
    let state: SessionsListState
    try {
      state = list.getSnapshot()
    } catch {
      return
    }
    const present: string[] = []
    for (const id of knownGhosts) {
      if (inFlight.has(id)) continue
      if (state.byId[id] !== undefined || state.ids.includes(id)) present.push(id)
    }
    if (present.length === 0) return
    for (const id of present) inFlight.add(id)
    void requestSuppress(present)
      .catch(() => {})
      .finally(() => {
        for (const id of present) inFlight.delete(id)
      })
  }

  const loadGhosts = async (): Promise<void> => {
    try {
      const result = await requestGhosts()
      if (disposed || result.ok !== true) return
      for (const id of result.ghosts) if (typeof id === 'string') knownGhosts.add(id)
      suppressPresent()
    } catch {
      // Best effort: the Host's own reconciliation still cleans up later.
    }
  }

  let unsubscribe: (() => void) | undefined
  try {
    unsubscribe = list.subscribe(suppressPresent)
  } catch {
    return undefined
  }
  void loadGhosts()
  return () => {
    disposed = true
    try {
      if (typeof unsubscribe === 'function') unsubscribe()
    } catch {
      // The store is already gone with the page.
    }
  }
}
