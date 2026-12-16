/**
 * Host entry of the plugin.
 *
 * Registers one authenticated route on the shared Connection Fetch channel, and
 * schedules reconciliation of leftovers from earlier deletes: once shortly
 * after activation, then a slow live-row pass. The route only answers on the
 * Host/Origin/authentication bridge the Connection service already enforces;
 * this plugin adds no second Fetch listener and no unauthenticated surface.
 * @module @deslrey/dsh-session-delete
 */
import type { Context } from '@deepseek-ai/cordis'
import { DELETE_PATH } from '../shared/protocol.js'
import { reasonOf } from './errors.js'
import { handleRequest } from './http.js'
import type { HostContextLike } from './ports.js'
import { reconcileLeftovers } from './reconcile.js'

/** Package identity, matching `package.json` and the bundle row in `cordis.patch.yml`. */
export const name = '@deslrey/dsh-session-delete'

/** The one Host service this entry hard-depends on; everything else is an optional read. */
export const inject: string[] = ['connection']

/** How long after activation leftover reconciliation runs, so boot settles first. */
const RECONCILE_DELAY_MS = 8_000

/**
 * Safety net for a ghost row that a later list refresh put back on a page whose
 * watcher missed it; the page's own watcher usually clears one immediately.
 */
const GHOST_RECHECK_MS = 120_000

/**
 * Register the delete route on the shared, already-authenticated Fetch channel,
 * and schedule one reconciliation of leftovers from earlier deletes.
 * @param ctx - Cordis context carrying the Connection service.
 */
export function apply(ctx: Context): void {
  // The one cast: everything below is checked structurally, and a missing
  // service degrades explicitly instead of being assumed present.
  const host = ctx as unknown as HostContextLike

  host.effect(
    () => host.connection.fetch.register({
      path: DELETE_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => handleRequest(host, request),
    }),
    'session-delete: delete route',
  )
  // One line per activation, so a running install can be told apart from a
  // previous module generation while the plugin is being developed.
  host.logger.info('session-delete: delete route ready (0.3)')

  // A Session opened in an earlier run was deleted from disk, but its in-memory
  // copy (and any cache row rewritten on the way out) survives until this
  // start. Reconcile both once the app has finished booting, then keep a slow
  // watch on the live rows only: a later list refresh can bring a ghost row
  // back, and no Host event reports that its log disappeared.
  host.inject(['sessionPersistence'], (scoped) => {
    scoped.effect(() => {
      let stopped = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const schedule = (delay: number, full: boolean): void => {
        timer = setTimeout(() => {
          if (stopped) return
          void reconcileLeftovers(scoped, { orphans: full })
            .catch((error: unknown) => {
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
        if (timer !== undefined) clearTimeout(timer)
      }
    }, 'session-delete: leftover reconciliation')
  })
}

// Exported for this package's own tests only; not part of the plugin contract.
export { reconcileLeftovers }
