/**
 * Multi-select state for batch deletion, shared across the slot trees that
 * render its parts: the menu entry, the row checkboxes (leading cell and hover
 * strip fallback), the floating batch bar, and the confirmation dialog.
 *
 * Rows are selected by Session id. A title is captured with the pick (from the
 * row's display title or the Session catalog) so the bar and the confirmation
 * dialog can name the selected Sessions without another round trip. Shift+click
 * adds the range between the last toggled row and the clicked row, in catalog
 * order. Leaving the mode always forgets the selection.
 */
import { useEffect, useState } from 'react'
import type { ClientSessionsService, SessionsListState } from './context.js'

/** One selected Session: id plus the title captured when it was picked. */
export interface BatchPick {
  readonly sessionId: string
  readonly title: string
}

/** The multi-select state components subscribe to. */
export interface BatchState {
  readonly selecting: boolean
  readonly picks: readonly BatchPick[]
  /** The last toggled Session, the fixed end of a Shift+click range. */
  readonly anchorId: string | undefined
}

const INITIAL: BatchState = { selecting: false, picks: [], anchorId: undefined }
let batchState: BatchState = INITIAL
const listeners = new Set<() => void>()

/** The Session catalog, captured at activation; picks read titles and order from it. */
let catalog: ClientSessionsService | undefined

/**
 * Remember the Client Session service the plugin was activated with.
 * @param sessions - the Client Session service, when the page has one.
 */
export function setBatchCatalog(sessions: ClientSessionsService | undefined): void {
  catalog = sessions
}

function publish(next: BatchState): void {
  batchState = next
  for (const listener of [...listeners]) listener()
}

function catalogState(): SessionsListState | undefined {
  try {
    return catalog?.list?.getSnapshot()
  } catch {
    return undefined
  }
}

/**
 * Read a Session's title from the catalog.
 * @param sessionId - Session to name.
 * @returns the trimmed title, or an empty string when the row has none.
 */
export function readBatchTitle(sessionId: string): string {
  const entry = catalogState()?.byId[sessionId]
  return typeof entry?.title === 'string' ? entry.title.trim() : ''
}

/** Row order for a Shift+click range: the catalog's order, or the pick order without a catalog. */
function readBatchOrder(): readonly string[] {
  const state = catalogState()
  if (state !== undefined && state.ids.length > 0) return state.ids
  return batchState.picks.map((item) => item.sessionId)
}

/**
 * Subscribe one component to the multi-select state.
 * @returns the current state, refreshed on every change.
 */
export function useBatchState(): BatchState {
  const [snapshot, setSnapshot] = useState<BatchState>(batchState)
  useEffect(() => {
    const listener = (): void => { setSnapshot(batchState) }
    listeners.add(listener)
    listener()
    return () => { listeners.delete(listener) }
  }, [])
  return snapshot
}

/** Enter multi-select mode with an empty selection (idempotent). */
export function enterBatch(): void {
  if (batchState.selecting) return
  publish({ selecting: true, picks: [], anchorId: undefined })
}

/** Leave multi-select mode and forget the selection. */
export function exitBatch(): void {
  if (!batchState.selecting && batchState.picks.length === 0) return
  publish(INITIAL)
}

/** Drop the selection but stay in multi-select mode. */
export function clearBatchPicks(): void {
  if (batchState.picks.length === 0 && batchState.anchorId === undefined) return
  publish({ ...batchState, picks: [], anchorId: undefined })
}

/**
 * Toggle one Session in the selection. The clicked row becomes the anchor for
 * a later Shift+click range.
 * @param sessionId - Session to toggle.
 * @param title - its display title, when the caller already has it.
 */
export function toggleBatchPick(sessionId: string, title = readBatchTitle(sessionId)): void {
  if (!batchState.selecting) return
  const picked = batchState.picks.some((item) => item.sessionId === sessionId)
  const picks = picked
    ? batchState.picks.filter((item) => item.sessionId !== sessionId)
    : [...batchState.picks, { sessionId, title }]
  publish({ ...batchState, picks, anchorId: sessionId })
}

/**
 * Add every Session between the anchor and this row (in catalog order) to the
 * selection. Without an anchor, or when either end is not in the catalog, this
 * behaves as a plain toggle.
 * @param sessionId - the clicked row.
 * @param title - its display title, when the caller already has it.
 */
export function rangeBatchPick(sessionId: string, title = readBatchTitle(sessionId)): void {
  if (!batchState.selecting) return
  const order = readBatchOrder()
  const anchor = batchState.anchorId
  const from = anchor === undefined ? -1 : order.indexOf(anchor)
  const to = order.indexOf(sessionId)
  if (anchor === undefined || anchor === sessionId || from < 0 || to < 0) {
    toggleBatchPick(sessionId, title)
    return
  }
  const start = Math.min(from, to)
  const end = Math.max(from, to)
  const chosen = new Set(batchState.picks.map((item) => item.sessionId))
  const picks = [...batchState.picks]
  for (const id of order.slice(start, end + 1)) {
    if (chosen.has(id)) continue
    picks.push({ sessionId: id, title: id === sessionId ? title : readBatchTitle(id) })
  }
  publish({ ...batchState, picks, anchorId: sessionId })
}

/**
 * Shrink the selection to the given ids, keeping multi-select mode on. Used
 * after a batch: failed sessions stay selected so they can be retried.
 * @param ids - ids to keep.
 */
export function retainBatchPicks(ids: readonly string[]): void {
  const keep = new Set(ids)
  const picks = batchState.picks.filter((item) => keep.has(item.sessionId))
  if (picks.length === 0) {
    publish(INITIAL)
    return
  }
  publish({ ...batchState, picks, anchorId: undefined })
}

/**
 * Remove one Session from the selection (for example after the single delete
 * action removed it).
 * @param sessionId - Session that no longer exists.
 */
export function removeBatchPick(sessionId: string): void {
  if (!batchState.picks.some((item) => item.sessionId === sessionId)) return
  publish({ ...batchState, picks: batchState.picks.filter((item) => item.sessionId !== sessionId) })
}
