/**
 * Narrow structural mirrors of the Host members this plugin touches.
 *
 * The plugin has no runtime dependency on a DSH package: these types are
 * erased at build time, and every service lookup is validated at runtime by
 * the helpers below. A missing service is reported as `undefined` and the
 * caller degrades or refuses explicitly; nothing is assumed to exist just
 * because a type says so.
 *
 * The entry receives a Cordis context; `HostContextLike` is the one cast the
 * Host half makes (`apply`), and everything after it is typed structurally.
 */

/** A Cordis-like logger. */
export interface LoggerLike {
  info(message: string): void
  warn(message: string): void
}

/** One event of a live Session, as far as ghost detection reads it. */
export interface SessionEventLike {
  readonly time?: unknown
}

/** A live Session, as far as this plugin reads it. */
export interface SessionLike {
  readonly id: string
  /** Number of events in the live log; `0` for a blank draft. */
  readonly seq?: unknown
  /** Event at a 0-based sequence number. */
  eventAt?(seq: number): SessionEventLike | undefined
}

/** The Session store's live view; both members are optional so a stub or an older service degrades. */
export interface SessionsLike {
  get?(id: string): SessionLike | undefined
  list?(): readonly SessionLike[]
}

/** One Workspace's accounting surface. */
export interface WorkspaceLike {
  detachSession?(sessionId: string): unknown
}

/**
 * The Workspace registry, as far as this plugin reads or writes it.
 * `archivedSessionIds` / `pinnedSessionIds` and `unpinSession` are recent
 * additions; a registry without them is handled as "nothing to prune".
 */
export interface WorkspaceRegistryLike {
  list(): readonly WorkspaceLike[]
  readonly archivedSessionIds?: readonly unknown[]
  readonly pinnedSessionIds?: readonly unknown[]
  archiveSession?(sessionId: string): unknown
  unarchiveSession?(sessionId: string): unknown
  unpinSession?(sessionId: string): unknown
}

/** Snapshot location fields the JSONL persistence backend exposes. */
export interface SessionSnapshotLike {
  readonly header?: unknown
  readonly location?: {
    readonly kind?: unknown
    readonly path?: unknown
  }
}

/** Session persistence service, as far as this plugin reads or removes a stored Session. */
export interface SessionPersistenceLike {
  stat(sessionId: string): Promise<SessionSnapshotLike | undefined>
}

/** One projection-cache table handle. */
export interface CacheTableLike {
  keys(): Iterable<unknown>
  delete(key: string): unknown
}

/** One storage-domain handle; only the cache table is opened here. */
export interface ProjectionCacheDomainLike {
  table(name: string): CacheTableLike | undefined
}

/** The storage domain service; this plugin opens only `session_projcache`. */
export interface StorageDomainLike {
  get(name: string): ProjectionCacheDomainLike | undefined
}

/** The exact Fetch route registration contract of the Connection service. */
export interface FetchRouteLike {
  path: string
  methods: readonly string[]
  requestBody: 'buffered'
  fetch(request: Request): Response | Promise<Response>
}

/** The Connection service's Fetch channel. */
export interface ConnectionLike {
  readonly fetch: {
    register(route: FetchRouteLike): unknown
  }
}

/** The Host context members this plugin uses; one cast at the entry, then structural typing. */
export interface HostContextLike {
  readonly connection: ConnectionLike
  readonly logger: LoggerLike
  effect(callback: () => unknown, label?: string): unknown
  get(name: string): unknown
  waterfall(name: string, request: unknown, next: () => Promise<readonly unknown[]>): Promise<unknown>
  inject(dependencies: readonly string[], callback: (scoped: HostContextLike) => void): unknown
  emit(event: string, ...args: readonly unknown[]): unknown
}

/**
 * Whether a value is a non-array object, for safe structural checks.
 * @param value - untrusted value.
 * @returns whether it can be indexed as a record.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Read the Session persistence service.
 *
 * A scoped context created by `ctx.inject(['sessionPersistence'], …)` carries
 * the service as a property; the main context answers it through `get`. Both
 * are checked so reconciliation works from either.
 * @param host - Host context.
 * @returns the service, or undefined when this deployment has none.
 */
export function getSessionPersistence(host: HostContextLike): SessionPersistenceLike | undefined {
  const carried = (host as { readonly sessionPersistence?: unknown }).sessionPersistence
  const value = carried !== undefined ? carried : host.get('sessionPersistence')
  return isRecord(value) && typeof value.stat === 'function'
    ? (value as unknown as SessionPersistenceLike)
    : undefined
}

/**
 * Read the live Session store's service object.
 * @param host - Host context.
 * @returns the object when it exposes at least one of `get` / `list`.
 */
export function getSessions(host: HostContextLike): SessionsLike | undefined {
  const value = host.get('sessions')
  if (!isRecord(value)) return undefined
  return typeof value.get === 'function' || typeof value.list === 'function'
    ? (value as unknown as SessionsLike)
    : undefined
}

/**
 * Whether a Session is still held in memory by the Session store or the agent
 * registry. DSH keeps the agent of any Session opened in this run until exit.
 * @param host - Host context.
 * @param sessionId - Session to look up.
 * @returns whether a live copy exists.
 */
export function findLiveSession(host: HostContextLike, sessionId: string): boolean {
  const sessions = getSessions(host)
  if (sessions !== undefined && typeof sessions.get === 'function' && sessions.get(sessionId) !== undefined) return true
  const agents = host.get('agents')
  if (isRecord(agents) && typeof agents.get === 'function') {
    const session = (agents as { get(id: string): unknown }).get(sessionId)
    if (session !== undefined) return true
  }
  return false
}

/**
 * Read the Workspace registry.
 * @param host - Host context.
 * @returns the registry, or undefined when this deployment has none.
 */
export function getWorkspaceRegistry(host: HostContextLike): WorkspaceRegistryLike | undefined {
  const value = host.get('workspaceRegistry')
  return isRecord(value) && typeof value.list === 'function'
    ? (value as unknown as WorkspaceRegistryLike)
    : undefined
}

/**
 * Read the storage domain service.
 * @param host - Host context.
 * @returns the service, or undefined when this deployment has none.
 */
export function getStorageDomain(host: HostContextLike): StorageDomainLike | undefined {
  const value = host.get('storageDomain')
  return isRecord(value) && typeof value.get === 'function'
    ? (value as unknown as StorageDomainLike)
    : undefined
}
