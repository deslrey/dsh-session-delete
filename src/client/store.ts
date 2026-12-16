/**
 * The handoff between the launchers and the single dialog: the menu row and the
 * batch bar arm it, and the dialog instance mounted in `shell.overlay` reads
 * the target. The nonce distinguishes one arming from the next, so state from
 * an earlier target never leaks into a later open.
 *
 * Two kinds of work share the dialog:
 * - `single`: delete one Session captured from the row menu;
 * - `batch`: delete the Sessions picked in multi-select mode, one by one.
 */
import { useEffect, useState } from 'react'
import type { BatchPick } from './batch.js'

/** What the row hands over: the Session and its display title. */
export interface ConfirmTargetInput {
  readonly sessionId: string
  readonly title: string
}

/** A single-Session target; `nonce` identifies this arming. */
export interface SingleTarget extends ConfirmTargetInput {
  readonly kind: 'single'
  readonly nonce: number
}

/** A batch target: the selected Sessions, in selection order. */
export interface BatchTarget {
  readonly kind: 'batch'
  readonly items: readonly BatchPick[]
  readonly nonce: number
}

/** An armed target, single or batch. */
export type ConfirmTarget = SingleTarget | BatchTarget

interface ConfirmStore {
  target: ConfirmTarget | undefined
  listeners: Set<() => void>
}

const confirmStore: ConfirmStore = { target: undefined, listeners: new Set() }

/** Distinguishes one arming from the next, so stale dialog state never leaks. */
let armNonce = 0

function notify(): void {
  for (const listener of [...confirmStore.listeners]) listener()
}

/**
 * Arm or clear the single-Session confirmation dialog.
 * @param target - the captured Session, or undefined to close.
 */
export function setConfirmTarget(target: ConfirmTargetInput | undefined): void {
  confirmStore.target = target === undefined
    ? undefined
    : { kind: 'single', sessionId: target.sessionId, title: target.title, nonce: ++armNonce }
  notify()
}

/**
 * Arm the batch confirmation dialog for the picked Sessions.
 * @param items - selected Sessions, in selection order; an empty selection does nothing.
 */
export function openBatchConfirm(items: readonly BatchPick[]): void {
  if (items.length === 0) return
  confirmStore.target = { kind: 'batch', items: [...items], nonce: ++armNonce }
  notify()
}

/**
 * Subscribe one dialog instance to the armed target.
 * @returns the armed target, or undefined.
 */
export function useConfirmTarget(): ConfirmTarget | undefined {
  const [value, setValue] = useState<ConfirmTarget | undefined>(confirmStore.target)
  useEffect(() => {
    const listener = (): void => { setValue(confirmStore.target) }
    confirmStore.listeners.add(listener)
    listener()
    return () => { confirmStore.listeners.delete(listener) }
  }, [])
  return value
}
