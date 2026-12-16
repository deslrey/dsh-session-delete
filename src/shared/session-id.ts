/**
 * Session id validation shared by both halves.
 *
 * A Session id as the store mints it (`session-<uuid>`): a single safe path
 * segment, so an id can never carry a separator or traversal into a path.
 */

/** Allowed shape of a Session id; anything else is refused before touching a path. */
export const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/**
 * Whether a request field is a Session id this plugin accepts.
 * @param value - untrusted request field.
 * @returns whether it is a non-empty, single-segment Session id.
 */
export function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && SESSION_ID_PATTERN.test(value)
}
