/**
 * Narrow structural mirrors of the Client context members this plugin uses.
 *
 * Only the slot service is hard-injected by the entry; the locale and Session
 * services are typed here because they arrive through the queue and the slot
 * injections. A missing Session catalog degrades to "no watcher" and no list
 * refresh instead of breaking the UI.
 */
import type { ComponentType } from 'react'
import type { Copy } from './copy.js'

/** The per-Session row summary this plugin reads from the catalog (title only). */
export interface SessionSummaryLike {
  readonly title?: unknown
}

/** The shape of the Session catalog snapshot this plugin reads. */
export interface SessionsListState {
  readonly ids: readonly string[]
  readonly byId: Readonly<Record<string, SessionSummaryLike>>
}

/** The catalog's observable store: read the snapshot, subscribe to changes. */
export interface SessionsListStore {
  getSnapshot(): SessionsListState
  subscribe(listener: () => void): () => void
}

/** The Client Session service, as far as this plugin reads it. */
export interface ClientSessionsService {
  refresh(): unknown
  readonly list?: SessionsListStore
}

/** One slot registration as the plugin issues it. */
export interface SlotRegistration {
  readonly name: string
  readonly id: string
  readonly order?: number
  readonly locale?: string
  readonly inject?: () => Record<string, unknown>
}

/** The Client slot service. */
export interface ClientSlotsService {
  inject(slot: string, callback: () => unknown): unknown
  // Slot components carry owner, injected, and locale props the host composes;
  // the entry only registers them, so the component type stays open.
  register(registration: SlotRegistration, component: ComponentType<any>): unknown
}

/** The Client locale service. */
export interface ClientLocaleService {
  register(namespace: string, dictionaries: Record<string, Copy>): unknown
}

/** The Client context the entry receives. */
export interface ClientContextLike {
  readonly slots: ClientSlotsService
  readonly locale: ClientLocaleService
  readonly sessions?: ClientSessionsService
  effect(callback: () => unknown, label?: string): unknown
}
