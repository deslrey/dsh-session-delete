/**
 * The one handoff between the menu row (which arms the dialog) and the dialog
 * (which is mounted frame-wide by `shell.overlay`): a tiny external store so a
 * row rendered anywhere can open the single dialog instance.
 *
 * The nonce distinguishes one arming from the next, so state from an earlier
 * target never leaks into a later open.
 */
import { useEffect, useState } from 'react'

/** What the row hands over: the Session and its display title. */
export interface ConfirmTargetInput {
  readonly sessionId: string
  readonly title: string
}

/** An armed target; `nonce` identifies this arming. */
export interface ConfirmTarget extends ConfirmTargetInput {
  readonly nonce: number
}

interface ConfirmStore {
  target: ConfirmTarget | undefined
  listeners: Set<() => void>
}

const confirmStore: ConfirmStore = { target: undefined, listeners: new Set() }

/** Distinguishes one arming from the next, so stale dialog state never leaks. */
let armNonce = 0

/**
 * Arm or clear the confirmation dialog.
 * @param target - the captured Session, or undefined to close.
 */
export function setConfirmTarget(target: ConfirmTargetInput | undefined): void {
  confirmStore.target = target === undefined
    ? undefined
    : { sessionId: target.sessionId, title: target.title, nonce: ++armNonce }
  for (const listener of [...confirmStore.listeners]) listener()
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
