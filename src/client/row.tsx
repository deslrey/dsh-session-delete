/**
 * One Session menu row: captures the Session and hands it to the dialog.
 *
 * The row is registered into the legacy external Session-menu slot, so the
 * host's shared menu supplies keyboard navigation and focus return; the row
 * owns its visibility, locale label, and dismissal through `useMenuOpenState`.
 */
import * as React from 'react'
import type { Translate } from './copy.js'
import { TrashIcon } from './icons.js'
import type { ConfirmTargetInput } from './store.js'

/** Props the host composes for the row: owner share, locale, hook context, and the plugin's opener. */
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
 * The menu row.
 * @param props - captured Session, menu dismissal hook, locale translator, and opener.
 * @returns the menu row.
 */
export function SessionDeleteRow({ sessionId, displayTitle, useMenuOpenState, t, openConfirm }: SessionDeleteRowProps): React.ReactElement {
  const [, setMenuOpen] = useMenuOpenState()
  const onSelect = (): void => {
    // Close the menu first: the dialog owns the rest of the interaction.
    setMenuOpen(false)
    openConfirm({
      sessionId,
      title: typeof displayTitle === 'string' ? displayTitle.trim() : '',
    })
  }
  return (
    <div className="dsh-sd-wrap">
      <div className="dsh-sd-separator" role="separator" />
      <button type="button" role="menuitem" className="dsh-sd-row" onClick={onSelect}>
        <span className="dsh-sd-icon" aria-hidden="true"><TrashIcon /></span>
        <span className="dsh-sd-label">{t('label')}</span>
      </button>
    </div>
  )
}
