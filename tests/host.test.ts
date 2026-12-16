// Host-half harness for the 0.3 Session stack: drives the route actions with
// stubbed Host services against real temporary session directories.
//
// It runs against the built `lib/index.js` (like the host loads it) after
// `npm run build`, which `npm test` performs. The plugin entry is untyped here
// on purpose: the stubs are deliberately partial, and each check asserts what
// the route did to them.
import { promises as fs, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const plugin: any = await import(new URL('../lib/index.js', import.meta.url).href)

const results: string[] = []
async function check(name: string, fn: () => unknown | Promise<unknown>): Promise<void> {
  try {
    await fn()
    results.push(`PASS ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function makeCtx(options: any = {}): { ctx: any; calls: any; registry: any; persistence: any } {
  const {
    snapshots = {},           // id -> snapshot | undefined | Error
    liveIds = [],             // ids present in sessions/agents
    sessions = [],            // live Session objects: { id, seq, eventAt }
    archive = 'ok',           // 'ok' | 'busy' | 'unknown' | 'error'
    activity = [],            // workspace/session-activity response
    archived = [], pinned = [],
    cacheKeys = [], cacheThrows = false,
    workspaces = ['ws-1'],
    removeThrows = false,
  } = options
  const calls: any = {
    deleted: [], archived: [], unarchived: [], pinned: [], unpinned: [], emitted: [],
    waterfall: [], injected: [], detached: [], errors: [],
  }
  const table: any = {
    keys(): IterableIterator<string> { return cacheKeys[Symbol.iterator]() },
    async delete(key: string): Promise<boolean> {
      if (cacheThrows) throw new Error('write chain refused')
      calls.deleted.push(`sessions/${key}`)
      return true
    },
  }
  const persistence: any = {
    async stat(id: string): Promise<unknown> {
      const entry = snapshots[id]
      if (entry instanceof Error) throw entry
      // Mirror the JSONL backend: a removed generation file means the Session is gone.
      if (entry !== undefined && typeof entry.location?.path === 'string' && !existsSync(entry.location.path)) return undefined
      return entry
    },
  }
  const sessionsStore: any = {
    get: (id: string) => (liveIds.includes(id) ? (sessions.find((s: any) => s.id === id) ?? { id, seq: 0 }) : undefined),
    list: () => sessions,
  }
  const registry: any = {
    archivedSessionIds: [...archived],
    pinnedSessionIds: [...pinned],
    list: () => workspaces.map((id: string) => ({
      id,
      sessionIds: [],
      async detachSession(sessionId: string): Promise<void> { calls.detached.push(`${id}:${sessionId}`) },
    })),
    async archiveSession(id: string): Promise<void> {
      if (archive === 'busy') {
        throw Object.assign(new Error(`cannot archive session '${id}': the session is active`), {
          name: 'WorkspaceActiveSessionError', sessionId: id, activity,
        })
      }
      if (archive === 'unknown') throw Object.assign(new Error('unknown session'), { name: 'WorkspaceUnknownSessionError' })
      if (archive === 'error') throw new Error('registry write failed')
      calls.archived.push(id)
      if (!registry.archivedSessionIds.includes(id)) registry.archivedSessionIds.push(id)
    },
    async unarchiveSession(id: string): Promise<void> {
      calls.unarchived.push(id)
      registry.archivedSessionIds = registry.archivedSessionIds.filter((x: string) => x !== id)
    },
    async pinSession(id: string): Promise<void> { calls.pinned.push(id) },
    async unpinSession(id: string): Promise<void> {
      calls.unpinned.push(id)
      registry.pinnedSessionIds = registry.pinnedSessionIds.filter((x: string) => x !== id)
    },
  }
  const get = (name: string): any => {
    if (name === 'sessions') return sessionsStore
    if (name === 'agents') return { get: (id: string) => (liveIds.includes(id) ? { id } : undefined) }
    if (name === 'sessionPersistence') return persistence
    if (name === 'storageDomain') return { get: () => ({ table: () => table }) }
    if (name === 'workspaceRegistry') return registry
    return undefined
  }
  const ctx: any = {
    effect(callback: () => unknown) { callback(); return () => {} },
    logger: { warn: () => {}, info: () => {}, error: () => {} },
    emit(event: string, ...args: unknown[]) { calls.emitted.push([event, ...args]) },
    get,
    inject(names: string[], callback: (scoped: any) => void) {
      calls.injected.push(names)
      callback({ sessionPersistence: persistence, get, logger: ctx.logger, emit: ctx.emit, effect: ctx.effect })
    },
    async waterfall(name: string, request: unknown, _next: () => Promise<unknown>) {
      calls.waterfall.push({ name, request })
      if (removeThrows) throw new Error('provider failed')
      return activity
    },
    connection: { fetch: { register(route: any) { calls.route = route; return async () => {} } } },
  }
  return { ctx, calls, registry, persistence }
}

function install(ctx: any): any {
  let captured: any
  const original = ctx.connection.fetch.register
  ctx.connection.fetch.register = (route: any) => { captured = route; return original(route) }
  plugin.apply(ctx)
  ctx.connection.fetch.register = original
  return captured
}

async function post(route: any, payload: unknown): Promise<{ status: number; body: any }> {
  const request = new Request('http://127.0.0.1/api/session-delete/delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })
  const response = await route.fetch(request)
  const text = await response.text()
  return { status: response.status, body: JSON.parse(text) }
}

const work = await fs.mkdtemp(path.join(os.tmpdir(), 'session-delete-test-'))
const project = path.join(work, '--D-code-test--')

async function makeSessionDir(id: string, extra: Record<string, string> = {}): Promise<{ dir: string; location: { kind: string; path: string } }> {
  const dir = path.join(project, id)
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(dir, 'session.v4.jsonl.zstd'), 'current')
  await fs.writeFile(path.join(dir, 'session.v3.jsonl.zstd'), 'older')
  for (const [name, content] of Object.entries(extra)) await fs.writeFile(path.join(dir, name), content)
  return { dir, location: { kind: 'jsonl', path: path.join(dir, 'session.v4.jsonl.zstd') } }
}

// A: a cold session: no archive, activity seam asked, everything local removed.
{
  const { dir, location } = await makeSessionDir('session-a')
  const { ctx, calls } = makeCtx({
    snapshots: { 'session-a': { header: { id: 'session-a' }, location } },
    archived: ['session-a'], pinned: ['session-a'],
  })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-a' })
  check('A: answer ok', () => assert.equal(answer.body.ok, true))
  check('A: no restart needed', () => assert.equal(answer.body.pendingRestart, false))
  check('A: directory removed', () => assert.equal(false, existsSync(dir)))
  check('A: two generations reported', () => assert.equal(answer.body.removedPaths.length, 2))
  check('A: projection cache dropped', () => assert.deepEqual(calls.deleted, ['sessions/session-a']))
  check('A: cold session is not archived', () => assert.deepEqual(calls.archived, []))
  check('A: activity seam asked', () => assert.deepEqual(calls.waterfall, [{ name: 'workspace/session-activity', request: { sessionId: 'session-a' } }]))
  check('A: stale archive mark removed', () => assert.deepEqual(calls.unarchived, ['session-a']))
  check('A: stale pin mark removed', () => assert.deepEqual(calls.unpinned, ['session-a']))
  check('A: workspace accounting detached', () => assert.deepEqual(calls.detached, ['ws-1:session-a']))
  check('A: removal broadcast', () => assert.deepEqual(calls.emitted, [['api-session/removed', 'session-a']]))
  check('A: leftover reconciliation scheduled', () => assert.deepEqual(calls.injected, [['sessionPersistence']]))
}

// B: foreign files in the session directory are kept, generations are removed.
{
  const { dir, location } = await makeSessionDir('session-b', { 'notes.txt': 'not ours' })
  const { ctx, calls } = makeCtx({ snapshots: { 'session-b': { header: { id: 'session-b' }, location } } })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-b' })
  check('B: answer ok', () => assert.equal(answer.body.ok, true))
  check('B: generation removed', () => assert.equal(existsSync(location.path), false))
  check('B: foreign file kept', () => assert.equal(existsSync(path.join(dir, 'notes.txt')), true))
  check('B: directory kept', () => assert.equal(existsSync(dir), true))
  check('B: still reported and broadcast', () => {
    assert.equal(answer.body.removedPaths.length, 2)
    assert.deepEqual(calls.emitted, [['api-session/removed', 'session-b']])
  })
}

// C: running work on a cold session refuses before anything changes.
{
  const { dir, location } = await makeSessionDir('session-c')
  const { ctx, calls } = makeCtx({
    snapshots: { 'session-c': { header: { id: 'session-c' }, location } },
    activity: [{ kind: 'job', items: [] }],
  })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-c' })
  check('C: refusal reason', () => assert.equal(answer.body.reason, 'busy'))
  check('C: activity family reported', () => assert.deepEqual(answer.body.activity, ['job']))
  check('C: nothing deleted', () => assert.equal(existsSync(dir), true))
  check('C: nothing broadcast', () => assert.deepEqual(calls.emitted, []))
  check('C: nothing archived', () => assert.deepEqual(calls.archived, []))
}

// D: an activity provider failure refuses instead of deleting blindly.
{
  const { dir, location } = await makeSessionDir('session-d')
  const { ctx } = makeCtx({ snapshots: { 'session-d': { header: { id: 'session-d' }, location } }, removeThrows: true })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-d' })
  check('D: admission failure reported', () => assert.equal(answer.body.reason, 'admission-failed'))
  check('D: nothing deleted', () => assert.equal(existsSync(dir), true))
}

// E: a live session is archived, its log deleted, and its row kept hidden.
{
  const { dir, location } = await makeSessionDir('session-e')
  const { ctx, calls, registry } = makeCtx({
    snapshots: { 'session-e': { header: { id: 'session-e' }, location } },
    liveIds: ['session-e'],
    sessions: [{ id: 'session-e', seq: 3, eventAt: () => ({ time: Date.now() - 3600000 }) }],
  })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-e' })
  check('E: answer ok', () => assert.equal(answer.body.ok, true))
  check('E: retained session deleted on disk', () => assert.equal(existsSync(dir), false))
  check('E: archived before deleting', () => assert.deepEqual(calls.archived, ['session-e']))
  check('E: archive mark kept for the in-memory copy', () => assert.deepEqual(calls.unarchived, []))
  check('E: restart finishes it', () => assert.equal(answer.body.pendingRestart, true))
  check('E: archive mark recorded', () => assert.deepEqual(registry.archivedSessionIds, ['session-e']))
  check('E: row removed from every list', () => assert.deepEqual(calls.emitted, [['api-session/removed', 'session-e']]))

  // The page can ask which ghosts exist and suppress a row a refresh restored.
  const listed = await post(route, { action: 'ghosts' })
  check('E: ghost listed', () => assert.deepEqual(listed.body.ghosts, ['session-e']))
  calls.emitted.length = 0
  const suppressed = await post(route, { action: 'suppress', sessionIds: ['session-e', 'session-unknown', '..\\bad'] })
  check('E: suppress accepts only real ghosts', () => assert.deepEqual(suppressed.body.suppressed, ['session-e']))
  check('E: suppress re-broadcasts removal', () => assert.deepEqual(calls.emitted, [['api-session/removed', 'session-e']]))
}

// F: running work on a live session is refused by archive admission.
{
  const { dir, location } = await makeSessionDir('session-f')
  const { ctx, calls } = makeCtx({
    snapshots: { 'session-f': { header: { id: 'session-f' }, location } },
    liveIds: ['session-f'],
    sessions: [{ id: 'session-f', seq: 3, eventAt: () => ({ time: Date.now() - 3600000 }) }],
    archive: 'busy',
    activity: [{ kind: 'turn', items: [] }],
  })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-f' })
  check('F: refusal reason', () => assert.equal(answer.body.reason, 'busy'))
  check('F: activity family reported', () => assert.deepEqual(answer.body.activity, ['turn']))
  check('F: nothing deleted', () => assert.equal(existsSync(dir), true))
  check('F: nothing broadcast', () => assert.deepEqual(calls.emitted, []))
}

// G: an unexpected archive failure leaves the log alone.
{
  const { dir, location } = await makeSessionDir('session-g')
  const { ctx, calls } = makeCtx({
    snapshots: { 'session-g': { header: { id: 'session-g' }, location } },
    liveIds: ['session-g'],
    sessions: [{ id: 'session-g', seq: 3 }],
    archive: 'error',
  })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-g' })
  check('G: refusal reason', () => assert.equal(answer.body.reason, 'archive-failed'))
  check('G: nothing deleted', () => assert.equal(existsSync(dir), true))
  check('G: nothing broadcast', () => assert.deepEqual(calls.emitted, []))
}

// H: a live session with no stored log (a blank draft) is only hidden.
{
  const { ctx, calls } = makeCtx({
    snapshots: {},
    liveIds: ['session-h'],
    sessions: [{ id: 'session-h', seq: 0 }],
  })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-h' })
  check('H: answer ok', () => assert.equal(answer.body.ok, true))
  check('H: no files removed', () => assert.deepEqual(answer.body.removedPaths, []))
  check('H: archived', () => assert.deepEqual(calls.archived, ['session-h']))
  check('H: restart finishes it', () => assert.equal(answer.body.pendingRestart, true))
  check('H: row removed', () => assert.deepEqual(calls.emitted, [['api-session/removed', 'session-h']]))
  const listed = await post(route, { action: 'ghosts' })
  check('H: blank ghost listed', () => assert.deepEqual(listed.body.ghosts, ['session-h']))
}

// I: an unknown id changes nothing.
{
  const { ctx, calls } = makeCtx({ snapshots: {} })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-missing' })
  check('I: refusal reason', () => assert.equal(answer.body.reason, 'not-found'))
  check('I: activity seam not asked', () => assert.deepEqual(calls.waterfall, []))
  check('I: nothing archived', () => assert.deepEqual(calls.archived, []))
}

// J: an unreadable stored session changes nothing.
{
  const { ctx, calls } = makeCtx({ snapshots: { 'session-j': new Error('corrupt') } })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-j' })
  check('J: refusal reason', () => assert.equal(answer.body.reason, 'unreadable'))
  check('J: message carried', () => assert.match(answer.body.message, /corrupt/))
  check('J: nothing archived', () => assert.deepEqual(calls.archived, []))
}

// K: a stored session location this plugin cannot remove rolls the archive back.
{
  const { ctx, calls, registry } = makeCtx({
    snapshots: { 'session-k': { header: { id: 'session-k' } } },
    liveIds: ['session-k'],
    sessions: [{ id: 'session-k', seq: 8, eventAt: () => ({ time: Date.now() - 3600000 }) }],
  })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-k' })
  check('K: refusal reason', () => assert.equal(answer.body.reason, 'unsupported-layout'))
  check('K: archive rolled back', () => assert.deepEqual(calls.unarchived, ['session-k']))
  check('K: no archive mark left', () => assert.deepEqual(registry.archivedSessionIds, []))
  check('K: nothing broadcast', () => assert.deepEqual(calls.emitted, []))
}

// L: a generation file that survives removal fails the delete and rolls back.
{
  const dir = path.join(project, 'session-l')
  await fs.mkdir(path.join(dir, 'session.v4.jsonl.zstd'), { recursive: true })
  const location = { kind: 'jsonl', path: path.join(dir, 'session.v4.jsonl.zstd') }
  const { ctx, calls } = makeCtx({
    snapshots: { 'session-l': { header: { id: 'session-l' }, location } },
    liveIds: ['session-l'],
    sessions: [{ id: 'session-l', seq: 8, eventAt: () => ({ time: Date.now() - 3600000 }) }],
  })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-l' })
  check('L: refusal reason', () => assert.equal(answer.body.reason, 'remove-failed'))
  check('L: archive rolled back', () => assert.deepEqual(calls.unarchived, ['session-l']))
  check('L: nothing broadcast', () => assert.deepEqual(calls.emitted, []))
}

// L2: a failed older generation never destroys the readable current log.
{
  const dir = path.join(project, 'session-l2')
  await fs.mkdir(path.join(dir, 'session.v3.jsonl.zstd'), { recursive: true })
  await fs.writeFile(path.join(dir, 'session.v4.jsonl.zstd'), 'current')
  const location = { kind: 'jsonl', path: path.join(dir, 'session.v4.jsonl.zstd') }
  const { ctx, calls } = makeCtx({ snapshots: { 'session-l2': { header: { id: 'session-l2' }, location } } })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-l2' })
  check('L2: refusal reason', () => assert.equal(answer.body.reason, 'remove-failed'))
  check('L2: current generation is still readable', () => assert.equal(existsSync(location.path), true))
  check('L2: nothing broadcast', () => assert.deepEqual(calls.emitted, []))
}

// M: request validation and unknown actions.
{
  const { ctx } = makeCtx({ snapshots: {} })
  const route = install(ctx)
  check('M: non-JSON is 400', async () => assert.equal((await post(route, 'not json')).status, 400))
  check('M: traversal is 400', async () => assert.equal((await post(route, { sessionId: '../../etc/passwd' })).status, 400))
  check('M: missing id is 400', async () => assert.equal((await post(route, {})).status, 400))
  check('M: unknown action is 400', async () => assert.equal((await post(route, { action: 'nope' })).status, 400))
  check('M: malformed suppress is 400', async () => assert.equal((await post(route, { action: 'suppress', sessionIds: 'x' })).status, 400))
}

// O: Cordis throws on property access for a service the context did not inject;
// the optional persistence read must go through get(), not a property.
{
  const { dir, location } = await makeSessionDir('session-o')
  const { ctx } = makeCtx({ snapshots: { 'session-o': { header: { id: 'session-o' }, location } } })
  Object.defineProperty(ctx, 'sessionPersistence', {
    configurable: true,
    get() { throw new Error('cannot get property "sessionPersistence" without inject') },
  })
  const route = install(ctx)
  const answer = await post(route, { sessionId: 'session-o' })
  check('O: delete reads the optional service through get()', () => assert.equal(answer.body.ok, true))
  check('O: session removed', () => assert.equal(existsSync(dir), false))
  const listed = await post(route, { action: 'ghosts' })
  check('O: ghosts reads the optional service through get()', () => assert.equal(listed.body.ok, true))
}

// N: reconcileLeftovers cleans ghosts, orphan cache rows, stale marks, and accounting.
{
  const deleted: string[] = []
  const emitted: any[] = []
  const detached: string[] = []
  const unarchived: string[] = []
  const unpinned: string[] = []
  const ctx: any = {
    sessionPersistence: {
      async stat(id: string): Promise<unknown> {
        if (id === 'ghost' || id === 'orphan-cache' || id === 'stale-archive' || id === 'stale-pin') return undefined
        return { header: { id } }
      },
    },
    logger: { warn: () => {}, info: () => {} },
    get(name: string): any {
      if (name === 'sessions') {
        return {
          list: () => [
            { id: 'ghost', seq: 12, eventAt: () => ({ time: Date.now() - 3600000 }) },
            { id: 'fresh-blank', seq: 0 },
            { id: 'alive', seq: 3, eventAt: () => ({ time: Date.now() - 3600000 }) },
            { id: 'just-started', seq: 2, eventAt: () => ({ time: Date.now() }) },
          ],
          get: (id: string) => (['ghost', 'fresh-blank', 'alive', 'just-started'].includes(id) ? { id } : undefined),
        }
      }
      if (name === 'storageDomain') {
        return {
          get: () => ({
            table: () => ({
              keys: () => ['ghost', 'orphan-cache', 'alive', 'fresh-blank', 'stale-archive'][Symbol.iterator](),
              async delete(key: string): Promise<boolean> { deleted.push(key); return true },
            }),
          }),
        }
      }
      if (name === 'sessionPersistence') return ctx.sessionPersistence
      if (name === 'workspaceRegistry') {
        return {
          archivedSessionIds: ['ghost', 'stale-archive', 'alive', 'stale-pin'],
          pinnedSessionIds: ['stale-pin', 'alive'],
          list: () => [{ id: 'ws', async detachSession(id: string): Promise<void> { detached.push(id) } }],
          async unarchiveSession(id: string): Promise<void> { unarchived.push(id) },
          async unpinSession(id: string): Promise<void> { unpinned.push(id) },
        }
      }
      return undefined
    },
    emit(event: string, ...args: unknown[]) { emitted.push([event, ...args]) },
  }
  const summary = await plugin.reconcileLeftovers(ctx, { orphans: true })
  check('N: ghost row broadcast', () => assert.deepEqual(emitted, [['api-session/removed', 'ghost']]))
  check('N: ghost cache row dropped', () => assert.equal(deleted.includes('ghost'), true))
  check('N: orphan cache row dropped', () => assert.equal(deleted.includes('orphan-cache'), true))
  check('N: existing and blank cache rows kept', () => {
    for (const kept of ['alive', 'fresh-blank']) assert.equal(deleted.includes(kept), false)
  })
  check('N: gone sessions detached from workspaces, live ones kept', () => {
    assert.equal(detached.includes('ghost'), true)
    assert.equal(detached.includes('orphan-cache'), true)
    assert.equal(detached.includes('stale-archive'), true)
    assert.equal(detached.includes('alive'), false)
    assert.equal(detached.includes('fresh-blank'), false)
  })
  check('N: stale archive marks pruned only', () => assert.deepEqual(unarchived.sort(), ['stale-archive', 'stale-pin']))
  check('N: stale pin marks pruned only', () => assert.deepEqual(unpinned, ['stale-pin']))
  check('N: summary', () => assert.deepEqual(summary.ghosts, ['ghost']))
}

await fs.rm(work, { recursive: true, force: true })
console.log(results.join('\n'))
process.exit(results.some((line) => line.startsWith('FAIL')) ? 1 : 0)
