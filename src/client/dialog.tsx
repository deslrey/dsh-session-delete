/**
 * The confirmation dialog, rendered into the frame-wide overlay layer.
 *
 * It mirrors the shipped Workspace-removal dialog: a cancel-first footer, a
 * danger-coloured destructive button, a `status` line while working, and an
 * `alert` line for failures. Running work keeps its explanation and offers no
 * doomed retry from behind the modal. A successful delete closes the dialog; a
 * retained Session leaves a notice that explains the one remaining in-memory
 * copy instead of refreshing the list (a refresh would only restore its row).
 */
import * as React from 'react'
import type { ClientSessionsService } from './context.js'
import type { Translate } from './copy.js'
import { knownGhosts } from './ghosts.js'
import { CloseIcon } from './icons.js'
import { requestDelete } from './transport.js'
import { setConfirmTarget, useConfirmTarget } from './store.js'

type ViewStatus = 'idle' | 'busy' | 'blocked' | 'failed'

interface ViewState {
  readonly nonce: number | null
  readonly status: ViewStatus
  readonly message: 'timeout' | null
}

interface Lingering {
  readonly title: string
  readonly text: string
}

/** Props the host composes for the overlay: locale translator and the plugin's Session service. */
export interface SessionDeleteDialogProps {
  /** Translator under the plugin's locale namespace. */
  readonly t: Translate
  /** Client Session service used to refresh the list after a cold delete. */
  readonly sessions?: ClientSessionsService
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

  const confirm = async (): Promise<void> => {
    // `target` is read once: a newer arming while the request runs must not
    // redirect the result. Closing during `busy` is disabled in the UI.
    if (target === undefined || busy || blocked) return
    const { sessionId, nonce } = target
    setView({ nonce, status: 'busy', message: null })
    try {
      const result = await requestDelete(sessionId)
      // `not-found` means the local data is already gone: the user's goal holds.
      if (result.ok === true || (result.ok === false && result.reason === 'not-found')) {
        // The delete is irreversible, so report the one shadow it can leave:
        // a retained Agent keeps the session in memory until this run ends.
        const pendingRestart = result.ok === true && result.pendingRestart === true
        if (pendingRestart) knownGhosts.add(sessionId)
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

  const title = target !== undefined ? target.title : ''
  const dialogTitle = lingering !== null ? lingering.title : t('dialog.title')
  const description = lingering !== null
    ? null
    : title === ''
      ? t('dialog.descNoTitle')
      : t('dialog.desc', { title })

  const body = lingering !== null
    ? <div className="dsh-sd-status" role="status">{lingering.text}</div>
    : busy
      ? <div className="dsh-sd-status" role="status">{t('dialog.deleting')}</div>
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
        {t('dialog.confirm')}
      </button>,
    ]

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
        {body === null ? null : <div className="dsh-sd-body">{body}</div>}
        <div className="dsh-sd-footer">{buttons}</div>
      </div>
    </div>
  )
}
