/**
 * The floating batch bar, mounted in `shell.overlay` and shown only while
 * multi-select mode is on. It summarizes the selection, offers Clear selection,
 * opens the batch confirmation dialog, and leaves the mode.
 *
 * It never calls the Host itself: the confirmation dialog owns the sequential
 * deletes and the result report, so a batch can only start behind the same
 * irreversible-action confirmation as a single delete.
 */
import * as React from 'react'
import type { BatchPick } from './batch.js'
import { clearBatchPicks, exitBatch, useBatchState } from './batch.js'
import type { Translate } from './copy.js'

/** Props the host composes: locale translator and the plugin's batch opener. */
export interface SessionBatchBarProps {
  /** Translator under the plugin's locale namespace. */
  readonly t: Translate
  /** Arms the batch confirmation dialog with the picked Sessions. */
  readonly openBatchConfirm: (items: readonly BatchPick[]) => void
}

/**
 * The batch bar.
 * @param props - locale translator and batch opener.
 * @returns the bar, or null while multi-select is off.
 */
export function SessionBatchBar({ t, openBatchConfirm }: SessionBatchBarProps): React.ReactElement | null {
  const { selecting, picks } = useBatchState()
  if (!selecting) return null
  const count = picks.length
  return (
    <div className="dsh-sd-batch" data-dsh-session-delete="batch-bar" role="region" aria-label={t('batch.bar.region')}>
      {count === 0
        ? <span className="dsh-sd-batch-hint">{t('batch.bar.hint')}</span>
        : <span className="dsh-sd-batch-count">{t('batch.bar.count', { n: String(count) })}</span>}
      {count === 0
        ? null
        : (
          <button type="button" className="dsh-sd-button dsh-sd-batch-clear" onClick={clearBatchPicks}>
            {t('batch.bar.clear')}
          </button>
        )}
      <button
        type="button"
        className="dsh-sd-button dsh-sd-button--danger dsh-sd-batch-delete"
        disabled={count === 0}
        onClick={() => { openBatchConfirm(picks) }}
      >
        {t('batch.bar.delete', { n: String(count) })}
      </button>
      <button type="button" className="dsh-sd-button dsh-sd-batch-exit" onClick={exitBatch}>
        {t('batch.bar.exit')}
      </button>
    </div>
  )
}
