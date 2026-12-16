/**
 * Session menu rows: "Multi-select" enters (or leaves) batch mode, and "Delete
 * session" captures the Session for the single confirmation dialog.
 *
 * The rows are registered into the legacy external Session-menu slot, so the
 * host's shared menu supplies keyboard navigation and focus return; each row
 * owns its visibility, locale label, and dismissal through `useMenuOpenState`.
 * The delete row stays available inside batch mode; a successful single delete
 * removes that Session from the selection.
 */
import * as React from 'react'
import { useBatchState, enterBatch, exitBatch } from './batch.js'
import type { Translate } from './copy.js'
import { SelectIcon, TrashIcon } from './icons.js'
import type { ConfirmTargetInput } from './store.js'

/** Props the host composes for the menu rows: owner share, locale, hook context, and the plugin's opener. */
export interface SessionDeleteRowProps {
  /** Session the row belongs to. */
  readonly sessionId: string
  /** Row display title: persisted title, or empty when the Session has none. */
  readonly displayTitle?: string
  /** The shared menu's open-state pair. */
  readonly useMenuOpenState: () => readonly [boolean, (open: boolean) => void]
  /** Translator under the plugin's locale namespace. */
  readonly t: Translate
  /** Arms the frame-wide dialog with the captured Session. */
  readonly openConfirm: (target: ConfirmTargetInput) => void
}

/**
 * The menu rows.
 * @param props - captured Session, menu dismissal hook, locale translator, and opener.
 * @returns the menu rows.
 */
export function SessionDeleteRow({ sessionId, displayTitle, useMenuOpenState, t, openConfirm }: SessionDeleteRowProps): React.ReactElement {
  const [, setMenuOpen] = useMenuOpenState()
  const { selecting } = useBatchState()

  const onSelect = (): void => {
    // Close the menu first: the dialog owns the rest of the interaction.
    setMenuOpen(false)
    openConfirm({
      sessionId,
      title: typeof displayTitle === 'string' ? displayTitle.trim() : '',
    })
  }

  const onToggleBatch = (): void => {
    setMenuOpen(false)
    if (selecting) exitBatch()
    else enterBatch()
  }

  return (
    <div className="dsh-sd-wrap">
      <div className="dsh-sd-separator" role="separator" />
      <button type="button" role="menuitem" className="dsh-sd-row dsh-sd-row--neutral" onClick={onToggleBatch}>
        <span className="dsh-sd-icon" aria-hidden="true"><SelectIcon /></span>
        <span className="dsh-sd-label">{t(selecting ? 'batch.menu.exit' : 'batch.menu.enter')}</span>
      </button>
      <button type="button" role="menuitem" className="dsh-sd-row dsh-sd-row--danger" onClick={onSelect}>
        <span className="dsh-sd-icon" aria-hidden="true"><TrashIcon /></span>
        <span className="dsh-sd-label">{t('label')}</span>
      </button>
    </div>
  )
}
