/**
 * Small helpers for thrown values: diagnostics must never throw themselves.
 */
import { isRecord } from './ports.js'

/**
 * Render one thrown value as a message.
 * @param error - thrown value.
 * @returns its message, or the stringified value.
 */
export function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Read a thrown value's `name`, which is how the Workspace registry's refusal
 * classes identify themselves.
 * @param error - thrown value.
 * @returns the name, when it carries a string one.
 */
export function errorName(error: unknown): string | undefined {
  return isRecord(error) && typeof error.name === 'string' ? error.name : undefined
}
