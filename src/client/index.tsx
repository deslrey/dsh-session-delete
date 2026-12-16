/**
 * Browser entry: registers the menu rows, the row checkboxes for multi-select,
 * the floating batch bar, and the confirmation dialog; installs the styles and
 * dictionaries as effects; and watches the Session catalog for ghosts.
 *
 * Only `slots`, `locale`, and `sessions` are injected; the host's shared
 * module table answers `react` alone, and the dialog copies the shipped modal's
 * markup, tokens, and interaction contract instead of loading a Harness Client
 * package.
 * @module @deslrey/dsh-session-delete/client
 */
import { setBatchCatalog } from './batch.js'
import { SessionBatchBar } from './batch-bar.js'
import { DICTIONARIES } from './copy.js'
import type { ClientContextLike } from './context.js'
import { SessionDeleteDialog } from './dialog.js'
import { installGhostWatcher } from './ghosts.js'
import { SessionPickAction, SessionPickLeading } from './pick.js'
import { SessionDeleteRow } from './row.js'
import { openBatchConfirm, setConfirmTarget } from './store.js'
import { STYLES } from './styles.js'

/** Locale namespace of this plugin's visible copy. */
const NS = 'sessionDelete'

/** Slot the built-in Session menu renders external rows into. */
const MENU_SLOT = 'sidebar.workspaces.session.menu.item'

/** Leading 16px cell before a Session row's title; rendered only for idle, non-archived rows. */
const LEADING_SLOT = 'sidebar.session.row.leading'

/** Hover button strip at the end of a Session row; its clicks never open the row. */
const ROW_ACTION_SLOT = 'sidebar.workspaces.session.row.action'

/** Frame-wide floating layer that owns dialogs and floating bars. */
const OVERLAY_SLOT = 'shell.overlay'

/** Services the entry needs before it may activate. */
export const inject: string[] = ['slots', 'locale', 'sessions']

/**
 * Install the stylesheet, the dictionaries, the menu rows, the multi-select
 * controls, the batch bar, the dialog, and the ghost watcher.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: ClientContextLike): void {
  // The batch store reads titles and row order from this catalog; rows picked
  // by the menu or a checkbox share the same picks with the bar and dialog.
  setBatchCatalog(ctx.sessions)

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

  ctx.slots.inject(OVERLAY_SLOT, () => ctx.slots.register({
    name: OVERLAY_SLOT,
    id: 'session-delete-batch',
    order: 110,
    locale: NS,
    inject: () => ({ openBatchConfirm }),
  }, SessionBatchBar))

  // Multi-select checkboxes: primary seat in the leading cell, plus a fallback
  // in the hover action strip for rows whose leading cell is not rendered
  // (status dot or archived). The stylesheet hides the fallback when the
  // leading pick is present, so a row never shows two checkboxes.
  ctx.slots.inject(LEADING_SLOT, () => ctx.slots.register({
    name: LEADING_SLOT,
    id: 'session-delete-pick-leading',
    order: 300,
    locale: NS,
  }, SessionPickLeading))

  ctx.slots.inject(ROW_ACTION_SLOT, () => ctx.slots.register({
    name: ROW_ACTION_SLOT,
    id: 'session-delete-pick-action',
    order: 300,
    locale: NS,
  }, SessionPickAction))

  // A Session deleted while its Agent stays in memory can come back into the
  // list on a later refresh. Watch the catalog and ask the Host to take the row
  // away again whenever a known ghost reappears, so no row is ever shown for a
  // log that no longer exists.
  ctx.effect(() => installGhostWatcher(ctx.sessions), 'session-delete: deleted-session row watcher')
}
