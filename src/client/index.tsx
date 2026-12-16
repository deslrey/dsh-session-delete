/**
 * Browser entry: registers the row and the confirmation dialog, installs the
 * styles and dictionaries as effects, and watches the Session catalog for
 * ghosts. Only `slots`, `locale`, and `sessions` are injected; the host's
 * shared module table answers `react` alone, and the dialog copies the shipped
 * modal's markup, tokens, and interaction contract instead of loading a
 * Harness Client package.
 * @module @deslrey/dsh-session-delete/client
 */
import { DICTIONARIES } from './copy.js'
import type { ClientContextLike } from './context.js'
import { SessionDeleteDialog } from './dialog.js'
import { installGhostWatcher } from './ghosts.js'
import { SessionDeleteRow } from './row.js'
import { setConfirmTarget } from './store.js'
import { STYLES } from './styles.js'

/** Locale namespace of this plugin's visible copy. */
const NS = 'sessionDelete'

/** Slot the built-in Session menu renders external rows into. */
const MENU_SLOT = 'sidebar.workspaces.session.menu.item'

/** Frame-wide floating layer that owns dialogs. */
const OVERLAY_SLOT = 'shell.overlay'

/** Services the entry needs before it may activate. */
export const inject: string[] = ['slots', 'locale', 'sessions']

/**
 * Install the stylesheet, the dictionaries, the menu row, and the dialog.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: ClientContextLike): void {
  ctx.effect(() => {
    const style = document.createElement('style')
    style.setAttribute('data-dsh-session-delete', '')
    style.textContent = STYLES
    document.head.appendChild(style)
    return () => { style.remove() }
  }, 'session-delete: styles')

  ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'session-delete: dictionaries')

  ctx.slots.inject(MENU_SLOT, () => ctx.slots.register({
    name: MENU_SLOT,
    id: 'session-delete',
    order: 500,
    locale: NS,
    inject: () => ({ openConfirm: setConfirmTarget }),
  }, SessionDeleteRow))

  ctx.slots.inject(OVERLAY_SLOT, () => ctx.slots.register({
    name: OVERLAY_SLOT,
    id: 'session-delete-confirm',
    order: 100,
    locale: NS,
    inject: () => ({ sessions: ctx.sessions }),
  }, SessionDeleteDialog))

  // A Session deleted while its Agent stays in memory can come back into the
  // list on a later refresh. Watch the catalog and ask the Host to take the row
  // away again whenever a known ghost reappears, so no row is ever shown for a
  // log that no longer exists.
  ctx.effect(() => installGhostWatcher(ctx.sessions), 'session-delete: deleted-session row watcher')
}
