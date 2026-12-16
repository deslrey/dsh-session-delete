/**
 * Remove the stored log of one Session.
 *
 * Only canonical generation files the JSONL persistence backend owns are
 * deleted, and the directory itself only when empty; foreign files in the same
 * directory are reported and left in place. The directory is never removed
 * recursively.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { reasonOf } from './errors.js'
import type { HostContextLike } from './ports.js'

/** Canonical generation file names owned by one Session directory: every released and current JSONL root, compressed or not. */
export const GENERATION_FILE = /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/

/** What one removal pass did. */
export interface RemovalResult {
  /** Generation files removed by this pass. */
  removed: string[]
  /** Generation files still present afterwards (a removal failed, or a writer recreated one). */
  remaining: string[]
  /** Files in the directory this plugin does not own and therefore kept. */
  leftovers: string[]
}

/**
 * Remove every canonical generation in the Session's own directory, then the
 * directory itself when nothing else is left in it.
 *
 * The selected (current) generation is deleted **last**: an error while
 * removing an older generation then leaves the readable log intact instead of
 * stranding the Session on an outdated generation. After the directory is
 * touched, the directory is read once more and any generation a writer
 * recreated is reported as remaining rather than silently counting as success.
 * @param host - Host context for logging.
 * @param locationPath - absolute path `sessionPersistence.stat` selected.
 * @returns removed paths, generations that survived, and foreign files kept.
 */
export async function removeGenerations(host: HostContextLike, locationPath: string): Promise<RemovalResult> {
  const directory = path.dirname(locationPath)
  let names: string[]
  try {
    names = await fs.readdir(directory)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { removed: [], remaining: [], leftovers: [] }
    throw error
  }

  const removed: string[] = []
  const remaining: string[] = []
  const leftovers = names.filter((name) => !GENERATION_FILE.test(name))
  const current = path.basename(locationPath)
  const generations = names.filter((name) => GENERATION_FILE.test(name)).sort((left, right) => {
    const leftCurrent = left === current ? 1 : 0
    const rightCurrent = right === current ? 1 : 0
    return leftCurrent - rightCurrent || left.localeCompare(right)
  })

  for (let index = 0; index < generations.length; index += 1) {
    const name = generations[index]
    if (name === undefined) continue
    const file = path.join(directory, name)
    try {
      await fs.rm(file, { force: true })
      removed.push(file)
    } catch (error) {
      remaining.push(...generations.slice(index))
      host.logger.warn(`session-delete: could not remove "${file}": ${reasonOf(error)}`)
      break
    }
  }

  if (remaining.length === 0) {
    try {
      await fs.rmdir(directory)
    } catch {
      // Still holds files this plugin does not own, or the directory is gone.
    }
    // A writer may have materialized a generation again while this ran; report
    // it instead of claiming success.
    let after: string[] = []
    try {
      after = await fs.readdir(directory)
    } catch {
      after = []
    }
    for (const name of after) {
      if (GENERATION_FILE.test(name)) remaining.push(name)
    }
  }

  return { removed, remaining, leftovers }
}
