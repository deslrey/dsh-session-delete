/**
 * The confirmation dialog, rendered into the frame-wide overlay layer. It
 * serves both the single-Session delete and the multi-select batch delete.
 *
 * It mirrors the shipped Workspace-removal dialog: a cancel-first footer, a
 * danger-coloured destructive button, a `status` line while working, and an
 * `alert` line for failures. Running work keeps its explanation and offers no
 * doomed retry from behind the modal.
 *
 * A single successful delete closes the dialog; a retained Session leaves a
 * notice that explains the one remaining in-memory copy instead of refreshing
 * the list (a refresh would only restore its row). A batch deletes the picked
 * Sessions one by one, shows progress, and then reports what happened:
 * successes leave the selection, failures stay selected for a retry and are
 * listed with their reason.
 */
import * as React from 'react'
import type { DeleteAnswer } from '../shared/protocol.js'
import { exitBatch, removeBatchPick, retainBatchPicks } from './batch.js'
import type { BatchTarget, SingleTarget } from './store.js'
import type { ClientSessionsService } from './context.js'
import type { Translate } from './copy.js'
import { knownGhosts } from './ghosts.js'
import { CloseIcon } from './icons.js'
import { requestDelete } from './transport.js'
import { setConfirmTarget, useConfirmTarget } from './store.js'

type ViewStatus = 'idle' | 'busy' | 'blocked' | 'failed'

/** Why one item of a batch was not deleted. */
type BatchFailureReason = 'busy' | 'timeout' | 'failed'

interface BatchFailure {
  readonly title: string
  readonly reason: BatchFailureReason
}

interface ViewState {
  readonly nonce: number | null
  readonly status: ViewStatus
  readonly message: 'timeout' | null
  /** Progress of a running batch: how many items have completed and how many there are. */
  readonly progress?: {
    readonly done: number
    readonly total: number
  }
}

interface Lingering {
  readonly title: string
  readonly text: string
  /** Failed batch items, listed with their reason. */
  readonly details?: readonly BatchFailure[]
  /** A second paragraph: pending in-memory copies, or a failed list refresh. */
  readonly note?: string
}

/** Props the host composes for the overlay: locale translator and the plugin's Session service. */
export interface SessionDeleteDialogProps {
  /** Translator under the plugin's locale namespace. */
  readonly t: Translate
  /** Client Session service used to refresh the list after deleting. */
  readonly sessions?: ClientSessionsService
}

/**
 * Render one Session title safely: an untitled Session gets a readable label
 * instead of an empty string.
 * @param t - translator.
 * @param title - captured title, possibly empty.
 * @returns the label to show.
 */
function titleLabel(t: Translate, title: string): string {
  return title === '' ? t('batch.untitled') : title
}

/**
 * Localized short reason for one failed batch item.
 * @param t - translator.
 * @param reason - failure kind.
 * @returns the short label shown beside the title.
 */
function reasonLabel(t: Translate, reason: BatchFailureReason): string {
  if (reason === 'busy') return t('batch.reason.busy')
  if (reason === 'timeout') return t('batch.reason.timeout')
  return t('batch.reason.failed')
}

/**
 * The dialog: one instance lives in `shell.overlay`, shows while a target is
 * armed or a completion notice lingers, and returns to idle for the next arming.
 * @param props - locale translator and the Client Session service.
 * @returns the dialog, or null while nothing is armed.
 */
export function SessionDeleteDialog({ t, sessions }: SessionDeleteDialogProps): React.ReactElement | null {
  const target = useConfirmTarget()
  const [view, setView] = React.useState<ViewState>({ nonce: null, status: 'idle', message: null })
  const [lingering, setLingering] = React.useState<Lingering | null>(null)
  const cancelRef = React.useRef<HTMLButtonElement | null>(null)
  const dialogRef = React.useRef<HTMLDivElement | null>(null)

  const single = target !== undefined && target.kind === 'single' ? target : undefined
  const batch = target !== undefined && target.kind === 'batch' ? target : undefined
  const open = target !== undefined || lingering !== null
  // A state entry belongs to exactly one arming: a newer target starts idle.
  const status: ViewStatus = target !== undefined && view.nonce === target.nonce ? view.status : 'idle'
  const busy = status === 'busy'
  const blocked = status === 'blocked'
  const failed = status === 'failed'

  const close = (): void => {
    if (busy) return
    setConfirmTarget(undefined)
    setLingering(null)
  }

  /** Delete one Session captured from the row menu. */
  const confirmSingle = async (armed: SingleTarget): Promise<void> => {
    const { sessionId, nonce } = armed
    setView({ nonce, status: 'busy', message: null })
    try {
      const result = await requestDelete(sessionId)
      // `not-found` means the local data is already gone: the user's goal holds.
      if (result.ok === true || (result.ok === false && result.reason === 'not-found')) {
        // The delete is irreversible, so report the one shadow it can leave:
        // a retained Agent keeps the session in memory until this run ends.
        const pendingRestart = result.ok === true && result.pendingRestart === true
        if (pendingRestart) knownGhosts.add(sessionId)
        removeBatchPick(sessionId)
        // A retained session is removed from every list by the Host's removal
        // broadcast; refreshing would only add its memory copy back.
        setConfirmTarget(undefined)
        setLingering(pendingRestart
          ? { title: t('dialog.doneTitle'), text: t('dialog.pendingRestart') }
          : null)
        if (pendingRestart) return
        try {
          await sessions?.refresh()
        } catch {
          setLingering({ title: t('dialog.doneTitle'), text: t('dialog.refreshFailed') })
        }
        return
      }
      if (result.reason === 'busy') {
        setView({ nonce, status: 'blocked', message: null })
        return
      }
      console.warn('[session-delete] delete refused:', result.reason, result.message)
      setView({ nonce, status: 'failed', message: null })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        setView({ nonce, status: 'failed', message: 'timeout' })
        return
      }
      console.warn('[session-delete] delete request failed:', error)
      setView({ nonce, status: 'failed', message: null })
    }
  }

  /**
   * Delete the picked Sessions one by one. A failure does not stop the rest;
   * failed items stay selected and are reported with their reason. The list is
   * refreshed once at the end unless a retained session makes that unhelpful.
   */
  const confirmBatch = async (armed: BatchTarget): Promise<void> => {
    const { items, nonce } = armed
    const total = items.length
    setView({ nonce, status: 'busy', message: null, progress: { done: 0, total } })
    const failures: BatchFailure[] = []
    const failedIds: string[] = []
    let deleted = 0
    let pendingRestart = 0

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]
      if (item === undefined) continue
      let outcome: DeleteAnswer | undefined
      try {
        outcome = await requestDelete(item.sessionId)
      } catch (error) {
        const timeout = error instanceof Error && error.name === 'AbortError'
        failedIds.push(item.sessionId)
        failures.push({ title: titleLabel(t, item.title), reason: timeout ? 'timeout' : 'failed' })
        if (timeout) console.warn('[session-delete] batch delete item timed out:', item.sessionId)
        else console.warn('[session-delete] batch delete item failed:', item.sessionId, error)
      }
      if (outcome !== undefined) {
        // `not-found` means the local data is already gone: the goal holds.
        if (outcome.ok === true || (outcome.ok === false && outcome.reason === 'not-found')) {
          deleted += 1
          if (outcome.ok === true && outcome.pendingRestart === true) {
            knownGhosts.add(item.sessionId)
            pendingRestart += 1
          }
        } else {
          failedIds.push(item.sessionId)
          failures.push({
            title: titleLabel(t, item.title),
            reason: outcome.reason === 'busy' ? 'busy' : 'failed',
          })
          console.warn('[session-delete] batch delete refused:', item.sessionId, outcome.reason, outcome.message)
        }
      }
      setView({ nonce, status: 'busy', message: null, progress: { done: index + 1, total } })
    }

    setConfirmTarget(undefined)
    if (failedIds.length > 0) retainBatchPicks(failedIds)
    else exitBatch()

    // A retained session is removed by the Host's broadcast; refreshing would
    // restore its row until the page watcher suppressed it again.
    let refreshNote: string | undefined
    if (pendingRestart === 0) {
      try {
        await sessions?.refresh()
      } catch {
        refreshNote = t('dialog.refreshFailed')
      }
    }
    const notes: string[] = []
    if (pendingRestart > 0) notes.push(t('batch.dialog.pendingRestart', { n: String(pendingRestart) }))
    if (refreshNote !== undefined) notes.push(refreshNote)

    const result: { title: string; text: string; details?: readonly BatchFailure[]; note?: string } = failedIds.length === 0
      ? { title: t('batch.dialog.doneTitle'), text: t('batch.dialog.done', { n: String(deleted) }) }
      : {
        title: t('batch.dialog.partialTitle'),
        text: t('batch.dialog.partial', { done: String(deleted), failed: String(failedIds.length) }),
        details: failures,
      }
    if (notes.length > 0) result.note = notes.join(' ')
    setLingering(result)
  }

  const confirm = async (): Promise<void> => {
    if (target === undefined || busy || blocked) return
    if (target.kind === 'batch') {
      await confirmBatch(target)
      return
    }
    await confirmSingle(target)
  }

  // Auto-focus the safe action on open, keep Tab inside the card, and close
  // on Escape while idle.
  React.useEffect(() => {
    if (!open) return
    const element = cancelRef.current
    if (element !== null) element.focus()
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Tab') {
        const card = dialogRef.current
        if (card === null) return
        const focusable = Array.from(card.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (first === undefined || last === undefined) return
        const active = document.activeElement
        if (event.shiftKey && (active === first || !card.contains(active))) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (active === last || !card.contains(active))) {
          event.preventDefault()
          first.focus()
        }
        return
      }
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (busy) return
      setConfirmTarget(undefined)
      setLingering(null)
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => { document.removeEventListener('keydown', onKeyDown, true) }
  }, [open, busy])

  if (!open) return null

  const title = single !== undefined ? single.title : ''
  const dialogTitle = lingering !== null
    ? lingering.title
    : batch !== undefined
      ? t('batch.dialog.title', { n: String(batch.items.length) })
      : t('dialog.title')
  const description = lingering !== null
    ? null
    : batch !== undefined
      ? t('batch.dialog.desc', { n: String(batch.items.length) })
      : title === ''
        ? t('dialog.descNoTitle')
        : t('dialog.desc', { title })

  const body = lingering !== null
    ? <div className="dsh-sd-status" role="status">{lingering.text}</div>
    : busy
      ? (
        <div className="dsh-sd-status" role="status">
          {batch !== undefined
            ? t('batch.dialog.progress', { done: String(view.progress?.done ?? 0), total: String(batch.items.length) })
            : t('dialog.deleting')}
        </div>
      )
      : blocked
        ? <div className="dsh-sd-problem" role="alert">{t('dialog.blocked')}</div>
        : failed
          ? <div className="dsh-sd-problem" role="alert">{view.message === 'timeout' ? t('dialog.timeout') : t('dialog.failed')}</div>
          : null

  const buttons = lingering !== null
    ? [
      <button key="close" ref={cancelRef} type="button" className="dsh-sd-button" onClick={close}>
        {t('dialog.close')}
      </button>,
    ]
    : [
      <button key="cancel" ref={cancelRef} type="button" className="dsh-sd-button" disabled={busy} onClick={close}>
        {t('dialog.cancel')}
      </button>,
      <button
        key="confirm"
        type="button"
        className="dsh-sd-button dsh-sd-button--danger"
        disabled={busy || blocked}
        onClick={() => { void confirm() }}
      >
        {batch !== undefined ? t('batch.dialog.confirm', { n: String(batch.items.length) }) : t('dialog.confirm')}
      </button>,
    ]

  // The picked Sessions, named before the irreversible step.
  const selectionList = batch !== undefined && lingering === null
    ? (
      <ul className="dsh-sd-batch-list">
        {batch.items.map((item) => (
          <li key={item.sessionId} className="dsh-sd-batch-item">
            <span className="dsh-sd-batch-item-title" title={item.title === '' ? undefined : item.title}>
              {titleLabel(t, item.title)}
            </span>
          </li>
        ))}
      </ul>
    )
    : null

  // Failed items after a batch, each with its reason.
  const resultDetails = lingering?.details !== undefined && lingering.details.length > 0
    ? (
      <ul className="dsh-sd-batch-list">
        {lingering.details.map((detail, index) => (
          <li key={`${String(index)}-${detail.title}`} className="dsh-sd-batch-item">
            <span className="dsh-sd-batch-item-title" title={detail.title}>{detail.title}</span>
            <span className="dsh-sd-batch-reason">{reasonLabel(t, detail.reason)}</span>
          </li>
        ))}
      </ul>
    )
    : null

  const resultNote = lingering?.note !== undefined && lingering.note !== ''
    ? <p className="dsh-sd-note">{lingering.note}</p>
    : null

  return (
    <div className="dsh-sd-layer" role="presentation">
      <div className="dsh-sd-mask" aria-hidden="true" onClick={close} />
      <div
        ref={dialogRef}
        className="dsh-sd-dialog"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={dialogTitle}
        aria-describedby={description === null ? undefined : 'dsh-session-delete-desc'}
      >
        <div className="dsh-sd-header">
          <h2 className="dsh-sd-title">{dialogTitle}</h2>
          <button
            type="button"
            className="dsh-sd-close"
            aria-label={t('dialog.close')}
            disabled={busy}
            onClick={close}
          >
            <CloseIcon />
          </button>
        </div>
        {description === null ? null : <p id="dsh-session-delete-desc" className="dsh-sd-description">{description}</p>}
        {selectionList}
        {body === null ? null : <div className="dsh-sd-body">{body}</div>}
        {resultDetails}
        {resultNote}
        <div className="dsh-sd-footer">{buttons}</div>
      </div>
    </div>
  )
}
