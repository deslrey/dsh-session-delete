/**
 * Row checkboxes for multi-select mode.
 *
 * The leading 16px cell (`sidebar.session.row.leading`) is the primary seat,
 * but the host renders it only for an idle, non-archived row: rows with a
 * status dot (running, pending interaction, new message) or archived rows fall
 * back to the hover action strip (`sidebar.workspaces.session.row.action`),
 * which the host hides whenever the leading pick is present (see the `:has`
 * rule in the stylesheet). Both checkboxes are rendered only while the mode is
 * on and toggle the shared selection store; Shift+click selects the range from
 * the last toggled row.
 *
 * The click handler keeps the event away from the row itself so ticking a box
 * never opens the Session; the action strip already contains its own clicks.
 */
import * as React from 'react'
import { useBatchState, rangeBatchPick, readBatchTitle, toggleBatchPick } from './batch.js'
import type { Translate } from './copy.js'

interface PickBaseProps {
  /** Session this row shows. */
  readonly sessionId: string
  /** Translator under the plugin's locale namespace. */
  readonly t: Translate
}

/** Props of the leading-cell checkbox: the owner projects only `sessionId`. */
export type SessionPickLeadingProps = PickBaseProps

/** Props of the hover-strip fallback checkbox: the owner also projects the row title. */
export interface SessionPickActionProps extends PickBaseProps {
  /** Row display title: persisted title, or empty when the Session has none. */
  readonly displayTitle?: string
}

interface PickRenderProps {
  readonly seat: 'leading' | 'action'
  readonly sessionId: string
  readonly title: string
  readonly picked: boolean
  readonly t: Translate
  readonly shiftRef: { current: boolean }
}

/**
 * Render one controlled checkbox bound to the selection store. Shift is
 * captured on `click` because the `change` event does not carry it.
 * @param props - seat, Session, resolved title, current pick state, translator, Shift ref.
 * @returns the checkbox element.
 */
function renderPick({ seat, sessionId, title, picked, t, shiftRef }: PickRenderProps): React.ReactElement {
  const name = title === '' ? t('batch.untitled') : title
  return (
    <span
      className={seat === 'leading' ? 'dsh-sd-pick-leading' : 'dsh-sd-pick-action'}
      data-dsh-session-delete="batch-pick"
      data-seat={seat}
    >
      <input
        type="checkbox"
        className="dsh-sd-check"
        checked={picked}
        aria-label={t('batch.pick', { title: name })}
        onClick={(event) => {
          event.stopPropagation()
          shiftRef.current = event.shiftKey
        }}
        onChange={() => {
          if (shiftRef.current) {
            shiftRef.current = false
            rangeBatchPick(sessionId, title)
            return
          }
          toggleBatchPick(sessionId, title)
        }}
      />
    </span>
  )
}

/**
 * The leading-cell checkbox: shown only in multi-select mode on idle rows.
 * @param props - captured Session and locale translator.
 * @returns the checkbox, or null while multi-select is off.
 */
export function SessionPickLeading({ sessionId, t }: SessionPickLeadingProps): React.ReactElement | null {
  const shiftRef = React.useRef(false)
  const state = useBatchState()
  if (!state.selecting) return null
  return renderPick({
    seat: 'leading',
    sessionId,
    title: readBatchTitle(sessionId),
    picked: state.picks.some((item) => item.sessionId === sessionId),
    t,
    shiftRef,
  })
}

/**
 * The hover-strip fallback checkbox: shown only in multi-select mode, for rows
 * whose leading cell is not rendered. The `:has` rule in the stylesheet hides
 * it when the leading pick is present.
 * @param props - captured Session, row title, and locale translator.
 * @returns the checkbox, or null while multi-select is off.
 */
export function SessionPickAction({ sessionId, displayTitle, t }: SessionPickActionProps): React.ReactElement | null {
  const shiftRef = React.useRef(false)
  const state = useBatchState()
  if (!state.selecting) return null
  const fromRow = typeof displayTitle === 'string' ? displayTitle.trim() : ''
  return renderPick({
    seat: 'action',
    sessionId,
    title: fromRow === '' ? readBatchTitle(sessionId) : fromRow,
    picked: state.picks.some((item) => item.sessionId === sessionId),
    t,
    shiftRef,
  })
}
