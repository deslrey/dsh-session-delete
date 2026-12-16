// Browser-half harness: loads the built Module Loader bundle with a stub React,
// mounts the menu row and dialog, and drives delete + ghost-watch flows with a
// stubbed fetch.
//
// It runs against the built `lib/client.js` after `npm run build`, which
// `npm test` performs. Only `react` may be required from the page's module
// table; the stub `require` fails the test on anything else.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const results: string[] = []
async function check(name: string, fn: () => unknown | Promise<unknown>): Promise<void> {
  try {
    await fn()
    results.push(`PASS ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
async function flush(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

// --- minimal React stand-in: per-component hook slots and effects -------------
function makeRuntime(): { React: any; render(component: any, props: any): any } {
  const instances = new Map<any, any>()
  function instanceOf(component: any): any {
    let instance = instances.get(component)
    if (instance === undefined) {
      instance = { hookState: [], refs: [], effects: [], dirty: false }
      instances.set(component, instance)
    }
    return instance
  }
  let current: any
  let index = 0
  const React: any = {
    createElement: (type: any, props: any, ...children: any[]) => ({ type, props: props ?? {}, children }),
    useState(initial: any) {
      const instance = current
      const slot = index++
      if (!(slot in instance.hookState)) instance.hookState[slot] = initial
      return [instance.hookState[slot], (next: any) => {
        instance.hookState[slot] = typeof next === 'function' ? next(instance.hookState[slot]) : next
        instance.dirty = true
      }]
    },
    useRef(initial: any) {
      const instance = current
      const slot = index++
      if (!(slot in instance.refs)) instance.refs[slot] = { current: initial }
      return instance.refs[slot]
    },
    useEffect(effect: () => unknown, deps: any[] | undefined) {
      const instance = current
      const slot = index++
      const previous = instance.effects[slot]
      const changed = previous === undefined || deps === undefined
        || deps.length !== previous.deps.length
        || deps.some((value: any, at: number) => !Object.is(value, previous.deps[at]))
      if (!changed) return
      instance.effects[slot] = { deps: deps ?? [], effect, cleanup: previous?.cleanup, fresh: true }
    },
  }
  function runEffects(instance: any): void {
    for (const entry of instance.effects) {
      if (entry === undefined || !entry.fresh) continue
      entry.fresh = false
      if (typeof entry.cleanup === 'function') entry.cleanup()
      const cleanup = entry.effect()
      entry.cleanup = typeof cleanup === 'function' ? cleanup : undefined
    }
  }
  return {
    React,
    render(component: any, props: any): any {
      const instance = instanceOf(component)
      current = instance
      let guard = 0
      let element: any
      do {
        if ((guard += 1) > 20) throw new Error('render loop did not settle')
        index = 0
        instance.dirty = false
        element = component(props)
        runEffects(instance)
      } while (instance.dirty)
      return element
    },
  }
}

// --- page + module-loader stand-ins -------------------------------------------
const documentStub: any = {
  baseURI: 'http://127.0.0.1:53606/',
  activeElement: null,
  head: { appendChild: () => {} },
  createElement: () => ({ setAttribute() {}, remove() {}, textContent: '' }),
  addEventListener() {},
  removeEventListener() {},
  // Sidebar rows the Shift-range reads for visual order; empty unless a test sets them.
  rows: [] as any[],
  querySelectorAll(selector: string): any[] {
    return selector === '[data-row-key^="session:"]' ? documentStub.rows : []
  },
}
;(globalThis as any).document = documentStub
;(globalThis as any).__DSH_TRANSPORT__ = undefined

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

/** Load one fresh copy of the bundle and mount it against fresh stubs. */
function loadPlugin(options: any = {}): any {
  const loader: any = { definition: undefined, load(definition: any) { this.definition = definition } }
  ;(globalThis as any).window = { __ModuleLoader__: loader }
  new Function('source', `window.__ModuleLoader__.load;\n${source}`)(source)
  assert.equal(loader.definition.id, '@deslrey/dsh-session-delete')

  const runtime = makeRuntime()
  const factory: any = loader.definition.factory((specifier: string) => {
    assert.equal(specifier, 'react')
    return runtime.React
  })
  for (const name of ['slots', 'locale', 'sessions']) assert.ok(factory.inject.includes(name))

  const registrations: any[] = []
  const dictionaries: any[] = []
  const calls: any[] = []
  let handler: (payload: any) => Promise<any> = options.handler ?? (async () => ({ ok: true, ghosts: [] }))
  let listState: any = options.list ?? { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }
  const subscribers = new Set<() => void>()
  const provided: any = {
    refreshCount: 0,
    async refresh(): Promise<void> { this.refreshCount += 1 },
    list: {
      getSnapshot: () => listState,
      subscribe: (fn: () => void) => { subscribers.add(fn); return () => { subscribers.delete(fn) } },
    },
  }
  const setList = (next: any): void => {
    listState = next
    for (const fn of [...subscribers]) fn()
  }
  const ctx: any = {
    effect(callback: () => any) { const dispose = callback(); return () => { if (typeof dispose === 'function') dispose() } },
    locale: { register(ns: string, dicts: any) { dictionaries.push([ns, dicts]); return () => {} } },
    slots: {
      inject(_slot: string, callback: () => any) { callback() },
      register(options: any, component: any) { registrations.push({ options, component }); return () => {} },
    },
    sessions: provided,
  }
  ;(globalThis as any).fetch = async (url: string, init: any) => {
    const payload = JSON.parse(init.body)
    calls.push({ url, payload })
    const result = await handler(payload)
    if (result instanceof Error) throw result
    return { status: 200, text: async () => JSON.stringify(result) }
  }
  factory.apply(ctx)

  const t = (key: string, values: Record<string, string> = {}): string => {
    const dict = dictionaries[0][1].en
    const template = dict[key]
    assert.ok(template !== undefined, `missing dictionary key ${key}`)
    return template.replace(/\{(\w+)\}/g, (_: string, name: string) => String(values[name] ?? ''))
  }
  const rowRegistration = registrations.find((entry) => entry.options.name === 'sidebar.workspaces.session.menu.item')
  const dialogRegistration = registrations.find((entry) => entry.options.id === 'session-delete-confirm')
  const barRegistration = registrations.find((entry) => entry.options.id === 'session-delete-batch')
  const leadingRegistration = registrations.find((entry) => entry.options.id === 'session-delete-pick-leading')
  const actionRegistration = registrations.find((entry) => entry.options.id === 'session-delete-pick-action')
  const openConfirm = rowRegistration.options.inject().openConfirm
  const openBatchConfirm = barRegistration.options.inject().openBatchConfirm
  const renderDialog = (): any => runtime.render(dialogRegistration.component, { t, sessions: provided })
  const renderRow = (): any => runtime.render(rowRegistration.component, {
    sessionId: 'session-abc',
    displayTitle: '请求协助解决问题',
    useMenuOpenState: () => [true, () => {}],
    t,
    openConfirm,
  })
  const renderBar = (): any => runtime.render(barRegistration.component, { t, openBatchConfirm })
  const renderPickLeading = (sessionId: string): any => runtime.render(leadingRegistration.component, { t, sessionId })
  const renderPickAction = (sessionId: string, displayTitle?: string): any => runtime.render(actionRegistration.component, { t, sessionId, displayTitle })
  const arm = (): any => {
    openConfirm({ sessionId: 'session-abc', title: '请求协助解决问题' })
    return renderDialog()
  }
  const confirmAndSettle = async (): Promise<any> => {
    openConfirm({ sessionId: 'session-abc', title: '请求协助解决问题' })
    const tree = renderDialog()
    byClass(tree, 'dsh-sd-button')[1].props.onClick()
    await flush()
    return renderDialog()
  }
  return {
    registrations, dictionaries, calls, provided, ctx, setList, rowRegistration, dialogRegistration,
    barRegistration, leadingRegistration, actionRegistration,
    openConfirm, openBatchConfirm, renderDialog, renderRow, renderBar, renderPickLeading, renderPickAction,
    arm, confirmAndSettle, t,
    setHandler: (next: (payload: any) => Promise<any>) => { handler = next },
  }
}

function findAll(element: any, predicate: (node: any) => boolean, found: any[] = []): any[] {
  if (Array.isArray(element)) {
    for (const child of element) findAll(child, predicate, found)
    return found
  }
  if (element === null || typeof element !== 'object') return found
  if (predicate(element)) found.push(element)
  for (const child of element.children ?? []) findAll(child, predicate, found)
  return found
}
function textOf(element: any): string {
  if (element === null || element === undefined) return ''
  if (typeof element === 'string') return element
  if (Array.isArray(element)) return element.map(textOf).join('')
  return (element.children ?? []).map(textOf).join('')
}
const byClass = (tree: any, name: string): any[] => findAll(tree, (node) => typeof node.props?.className === 'string'
  && node.props.className.split(' ').includes(name))

/** Simulate a checkbox click: `onClick` carries Shift, `onChange` applies the pick. */
function tickCheckbox(tree: any, options: { shift?: boolean } = {}): void {
  const input = findAll(tree, (node) => node.type === 'input')[0]
  assert.ok(input !== undefined, 'a checkbox is rendered')
  input.props.onClick({ stopPropagation() {}, shiftKey: options.shift === true })
  input.props.onChange()
}

/** Enter multi-select mode through the row menu's "Multi-select" row. */
function enterBatch(app: any): void {
  byClass(app.renderRow(), 'dsh-sd-row--neutral')[0].props.onClick()
}

// --- the main instance ---------------------------------------------------------
const app = loadPlugin()

await check('registers dictionaries, row, dialog, and asks for existing ghosts', async () => {
  await flush()
  assert.deepEqual(app.dictionaries.map(([ns]: [string, any]) => ns), ['sessionDelete'])
  assert.ok(app.rowRegistration !== undefined)
  assert.ok(app.dialogRegistration !== undefined)
  assert.deepEqual(app.calls[0].payload, { action: 'ghosts' })
})

await check('the row captures the Session and the dialog states the consequences', () => {
  const tree = app.renderRow()
  assert.match(textOf(tree), /Delete session/)
  assert.equal(byClass(tree, 'dsh-sd-row').length, 2)
  assert.match(textOf(tree), /Multi-select/)
  byClass(tree, 'dsh-sd-row--danger')[0].props.onClick()
  const dialog = app.renderDialog()
  const card = byClass(dialog, 'dsh-sd-dialog')[0]
  assert.equal(card.props['aria-modal'], 'true')
  assert.equal(card.props['aria-describedby'], 'dsh-session-delete-desc')
  assert.match(textOf(dialog), /permanently removed/)
  assert.equal(byClass(dialog, 'dsh-sd-button').length, 2)
})

await check('cancel closes without a request', async () => {
  const before = app.calls.length
  const tree = app.renderDialog()
  byClass(tree, 'dsh-sd-button')[0].props.onClick()
  assert.equal(app.renderDialog(), null)
  assert.equal(app.calls.length, before)
})

await check('a cold delete posts action delete, closes, and refreshes the list', async () => {
  app.setHandler(async () => ({ ok: true, pendingRestart: false }))
  app.provided.refreshCount = 0
  const after = await app.confirmAndSettle()
  assert.equal(after, null)
  const last = app.calls[app.calls.length - 1]
  assert.deepEqual(last.payload, { action: 'delete', sessionId: 'session-abc' })
  assert.equal(app.provided.refreshCount, 1)
})

await check('a retained delete shows the notice and refreshes nothing', async () => {
  app.setHandler(async (payload: any) => payload.action === 'delete' ? { ok: true, pendingRestart: true } : { ok: true })
  app.provided.refreshCount = 0
  const after = await app.confirmAndSettle()
  assert.ok(after !== null)
  assert.match(textOf(after), /Session deleted/)
  assert.match(textOf(after), /in-memory copy is cleared when the app restarts/)
  assert.equal(app.provided.refreshCount, 0)
  byClass(after, 'dsh-sd-button')[0].props.onClick()
  assert.equal(app.renderDialog(), null)
})

await check('a ghost row that reappears is suppressed again', async () => {
  app.setHandler(async (payload: any) => payload.action === 'suppress'
    ? { ok: true, suppressed: payload.sessionIds }
    : { ok: true, ghosts: [] })
  app.calls.length = 0
  // The deleted session's row comes back into the catalog on a refresh.
  app.setList({ ids: ['session-abc'], byId: { 'session-abc': { sessionId: 'session-abc' } }, phase: 'ready', projectionsBySession: {} })
  await flush()
  const suppress = app.calls.filter((call: any) => call.payload.action === 'suppress')
  assert.equal(suppress.length, 1)
  assert.deepEqual(suppress[0].payload, { action: 'suppress', sessionIds: ['session-abc'] })
  // The row is gone again: no repeated suppress while it is absent.
  app.calls.length = 0
  app.setList({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} })
  await flush()
  assert.equal(app.calls.filter((call: any) => call.payload.action === 'suppress').length, 0)
})

await check('an open session is explained and cannot be retried behind the modal', async () => {
  app.setHandler(async () => ({ ok: false, reason: 'busy', activity: ['turn'] }))
  const after = await app.confirmAndSettle()
  assert.match(textOf(after), /work in progress/)
  assert.equal(byClass(after, 'dsh-sd-button')[1].props.disabled, true)
})

await check('a failed or timed-out delete is reported without raw transport text', async () => {
  app.setHandler(async () => new Error('gateway exploded'))
  assert.match(textOf(await app.confirmAndSettle()), /could not be deleted/)
  app.setHandler(async () => {
    const error = new Error('aborted')
    error.name = 'AbortError'
    throw error
  })
  assert.match(textOf(await app.confirmAndSettle()), /timed out/)
})

// --- a fresh instance mounted with a pre-existing ghost row --------------------
await check('mounting with an existing ghost row suppresses it', async () => {
  const second = loadPlugin({
    list: { ids: ['ghost-x'], byId: { 'ghost-x': { sessionId: 'ghost-x' } }, phase: 'ready', projectionsBySession: {} },
    handler: async (payload: any) => payload.action === 'ghosts'
      ? { ok: true, ghosts: ['ghost-x'] }
      : payload.action === 'suppress' ? { ok: true, suppressed: payload.sessionIds } : { ok: true },
  })
  await flush()
  const suppress = second.calls.filter((call: any) => call.payload.action === 'suppress')
  assert.equal(suppress.length, 1)
  assert.deepEqual(suppress[0].payload, { action: 'suppress', sessionIds: ['ghost-x'] })
})

await check('a page without the sessions catalog still mounts the UI', async () => {
  const loader: any = { definition: undefined, load(definition: any) { this.definition = definition } }
  ;(globalThis as any).window = { __ModuleLoader__: loader }
  new Function('source', `window.__ModuleLoader__.load;\n${source}`)(source)
  const runtime = makeRuntime()
  const factory: any = loader.definition.factory(() => runtime.React)
  const registrations: any[] = []
  const ctx: any = {
    effect(callback: () => any) { callback() },
    locale: { register() { return () => {} } },
    slots: {
      inject(_slot: string, callback: () => any) { callback() },
      register(options: any, component: any) { registrations.push({ options, component }); return () => {} },
    },
    sessions: {},
  }
  factory.apply(ctx)
  assert.equal(registrations.length, 5)
})

// --- multi-select and batch delete ---------------------------------------------
await check('multi-select mode shows row checkboxes, supports a Shift range, clears, and exits', async () => {
  const batchApp = loadPlugin()
  batchApp.setList({
    ids: ['session-a', 'session-b', 'session-c'],
    byId: { 'session-a': { title: 'Alpha' }, 'session-b': { title: 'Beta' }, 'session-c': { title: 'Gamma' } },
    phase: 'ready', projectionsBySession: {},
  })
  await flush()
  // Before entering the mode, neither checkbox seat renders.
  assert.equal(batchApp.renderPickLeading('session-a'), null)
  assert.equal(batchApp.renderPickAction('session-b', 'Beta'), null)

  // The row menu enters multi-select mode.
  enterBatch(batchApp)
  assert.match(textOf(batchApp.renderRow()), /Exit multi-select/)

  // Tick A, then Shift+click C: the range A..C is added in catalog order.
  tickCheckbox(batchApp.renderPickLeading('session-a'))
  tickCheckbox(batchApp.renderPickLeading('session-c'), { shift: true })
  let bar = batchApp.renderBar()
  assert.match(textOf(bar), /3 selected/)
  assert.equal(byClass(bar, 'dsh-sd-batch-clear').length, 1)

  // The hover-strip fallback checkbox exists and reflects the pick.
  const fallbackInput = findAll(batchApp.renderPickAction('session-b', 'Beta'), (node) => node.type === 'input')[0]
  assert.equal(fallbackInput.props.checked, true)

  // Clear keeps the mode on; exit leaves it.
  byClass(bar, 'dsh-sd-batch-clear')[0].props.onClick()
  bar = batchApp.renderBar()
  assert.match(textOf(bar), /Tick sessions/)
  assert.equal(byClass(bar, 'dsh-sd-batch-delete')[0].props.disabled, true)
  byClass(bar, 'dsh-sd-batch-exit')[0].props.onClick()
  assert.equal(batchApp.renderBar(), null)
  assert.equal(batchApp.renderPickLeading('session-a'), null)

  // The menu entry toggles the mode too: its second click leaves.
  enterBatch(batchApp)
  tickCheckbox(batchApp.renderPickLeading('session-a'))
  assert.match(textOf(batchApp.renderRow()), /Exit multi-select/)
  enterBatch(batchApp)
  assert.equal(batchApp.renderBar(), null)
})

await check('a batch delete confirms, shows progress, deletes each session in order, refreshes, and exits', async () => {
  const batchApp = loadPlugin()
  batchApp.setList({
    ids: ['session-a', 'session-b'],
    byId: { 'session-a': { title: 'Alpha' }, 'session-b': { title: 'Beta' } },
    phase: 'ready', projectionsBySession: {},
  })
  await flush()
  enterBatch(batchApp)
  tickCheckbox(batchApp.renderPickLeading('session-a'))
  tickCheckbox(batchApp.renderPickLeading('session-b'))

  // Hold the second delete so the in-flight progress line can be observed.
  let release: (() => void) | undefined
  const gate = new Promise<void>((resolve) => { release = resolve })
  batchApp.setHandler(async (payload: any) => {
    if (payload.action === 'delete' && payload.sessionId === 'session-b') await gate
    return { ok: true, pendingRestart: false }
  })
  batchApp.calls.length = 0
  batchApp.provided.refreshCount = 0

  byClass(batchApp.renderBar(), 'dsh-sd-batch-delete')[0].props.onClick()
  const dialog = batchApp.renderDialog()
  assert.match(textOf(dialog), /Delete 2 sessions\?/)
  assert.match(textOf(dialog), /Alpha/)
  assert.match(textOf(dialog), /Beta/)
  assert.equal(byClass(dialog, 'dsh-sd-button').length, 2)

  byClass(dialog, 'dsh-sd-button--danger')[0].props.onClick()
  await flush()
  assert.match(textOf(batchApp.renderDialog()), /Deleting 1\/2…/)
  release?.()
  await flush()

  const after = batchApp.renderDialog()
  assert.match(textOf(after), /Batch delete finished/)
  assert.match(textOf(after), /Deleted 2 sessions\./)
  const deletes = batchApp.calls.filter((call: any) => call.payload.action === 'delete')
  assert.deepEqual(deletes.map((call: any) => call.payload.sessionId), ['session-a', 'session-b'])
  assert.equal(batchApp.provided.refreshCount, 1)
  assert.equal(batchApp.renderBar(), null)
  byClass(after, 'dsh-sd-button')[0].props.onClick()
  assert.equal(batchApp.renderDialog(), null)
})

await check('a busy or timed-out item does not stop the batch, stays selected, and can be retried', async () => {
  const batchApp = loadPlugin()
  batchApp.setList({
    ids: ['session-a', 'session-b', 'session-c'],
    byId: { 'session-a': { title: 'Alpha' }, 'session-b': { title: 'Beta' }, 'session-c': { title: 'Gamma' } },
    phase: 'ready', projectionsBySession: {},
  })
  await flush()
  enterBatch(batchApp)
  tickCheckbox(batchApp.renderPickLeading('session-a'))
  tickCheckbox(batchApp.renderPickLeading('session-b'))
  tickCheckbox(batchApp.renderPickLeading('session-c'))

  batchApp.setHandler(async (payload: any) => {
    if (payload.action !== 'delete') return { ok: true, ghosts: [] }
    if (payload.sessionId === 'session-b') return { ok: false, reason: 'busy', activity: ['turn'] }
    if (payload.sessionId === 'session-c') {
      const error = new Error('aborted')
      error.name = 'AbortError'
      throw error
    }
    return { ok: true, pendingRestart: false }
  })
  batchApp.provided.refreshCount = 0
  batchApp.calls.length = 0

  byClass(batchApp.renderBar(), 'dsh-sd-batch-delete')[0].props.onClick()
  byClass(batchApp.renderDialog(), 'dsh-sd-button--danger')[0].props.onClick()
  await flush()

  const after = batchApp.renderDialog()
  assert.match(textOf(after), /Some sessions were not deleted/)
  assert.match(textOf(after), /Deleted 1; not deleted: 2\./)
  assert.match(textOf(after), /Beta/)
  assert.match(textOf(after), /work in progress/)
  assert.match(textOf(after), /Gamma/)
  assert.match(textOf(after), /request timed out/)
  assert.equal(batchApp.provided.refreshCount, 1)
  byClass(after, 'dsh-sd-button')[0].props.onClick()
  assert.equal(batchApp.renderDialog(), null)
  assert.match(textOf(batchApp.renderBar()), /2 selected/)

  // Retry only the two failures.
  batchApp.setHandler(async () => ({ ok: true, pendingRestart: false }))
  batchApp.calls.length = 0
  byClass(batchApp.renderBar(), 'dsh-sd-batch-delete')[0].props.onClick()
  const retryDialog = batchApp.renderDialog()
  assert.match(textOf(retryDialog), /Delete 2 sessions\?/)
  assert.match(textOf(retryDialog), /Beta/)
  assert.match(textOf(retryDialog), /Gamma/)
  byClass(retryDialog, 'dsh-sd-button--danger')[0].props.onClick()
  await flush()
  const done = batchApp.renderDialog()
  assert.match(textOf(done), /Batch delete finished/)
  assert.match(textOf(done), /Deleted 2 sessions\./)
  assert.equal(batchApp.renderBar(), null)
  byClass(done, 'dsh-sd-button')[0].props.onClick()
})

await check('a retained batch item is remembered as a ghost and the list is not refreshed', async () => {
  const batchApp = loadPlugin()
  batchApp.setList({
    ids: ['session-a', 'session-b'],
    byId: { 'session-a': { title: 'Alpha' }, 'session-b': { title: 'Beta' } },
    phase: 'ready', projectionsBySession: {},
  })
  await flush()
  enterBatch(batchApp)
  tickCheckbox(batchApp.renderPickLeading('session-a'))
  tickCheckbox(batchApp.renderPickLeading('session-b'))

  batchApp.setHandler(async (payload: any) => payload.action === 'delete' ? { ok: true, pendingRestart: true } : { ok: true, ghosts: [] })
  batchApp.provided.refreshCount = 0
  batchApp.calls.length = 0
  byClass(batchApp.renderBar(), 'dsh-sd-batch-delete')[0].props.onClick()
  byClass(batchApp.renderDialog(), 'dsh-sd-button--danger')[0].props.onClick()
  await flush()

  const after = batchApp.renderDialog()
  assert.match(textOf(after), /Batch delete finished/)
  assert.match(textOf(after), /2 still keep an in-memory copy during this run; it is cleared when the app restarts\./)
  assert.equal(batchApp.provided.refreshCount, 0)
  assert.equal(batchApp.renderBar(), null)
  byClass(after, 'dsh-sd-button')[0].props.onClick()

  // A later refresh that restores the rows is suppressed for both ghosts.
  batchApp.calls.length = 0
  batchApp.setList({
    ids: ['session-a', 'session-b'],
    byId: { 'session-a': { title: 'Alpha' }, 'session-b': { title: 'Beta' } },
    phase: 'ready', projectionsBySession: {},
  })
  await flush()
  const suppress = batchApp.calls.filter((call: any) => call.payload.action === 'suppress')
  assert.equal(suppress.length, 1)
  assert.deepEqual([...suppress[0].payload.sessionIds].sort(), ['session-a', 'session-b'])
})

await check('a Shift range follows the visual sidebar order when rows are in the DOM', async () => {
  const batchApp = loadPlugin()
  batchApp.setList({
    ids: ['session-a', 'session-b', 'session-c'],
    byId: { 'session-a': { title: 'Alpha' }, 'session-b': { title: 'Beta' }, 'session-c': { title: 'Gamma' } },
    phase: 'ready', projectionsBySession: {},
  })
  // The rendered rows are C, A, B: a different order from the catalog's A, B, C.
  documentStub.rows = ['session-c', 'session-a', 'session-b'].map((id) => ({
    getAttribute: (name: string) => (name === 'data-row-key' ? `session:${id}` : null),
  }))
  await flush()
  enterBatch(batchApp)
  tickCheckbox(batchApp.renderPickLeading('session-a'))
  tickCheckbox(batchApp.renderPickLeading('session-c'), { shift: true })
  // Visual range C..A is {C, A}; catalog order would have added B as well.
  assert.match(textOf(batchApp.renderBar()), /2 selected/)
  byClass(batchApp.renderBar(), 'dsh-sd-batch-exit')[0].props.onClick()
  documentStub.rows = []
})

await check('a single delete inside multi-select mode drops that Session from the selection', async () => {
  const batchApp = loadPlugin()
  batchApp.setList({
    ids: ['session-abc', 'session-b'],
    byId: { 'session-abc': { title: 'Alpha' }, 'session-b': { title: 'Beta' } },
    phase: 'ready', projectionsBySession: {},
  })
  await flush()
  enterBatch(batchApp)
  tickCheckbox(batchApp.renderPickLeading('session-abc'))
  tickCheckbox(batchApp.renderPickLeading('session-b'))
  batchApp.setHandler(async () => ({ ok: true, pendingRestart: false }))
  batchApp.calls.length = 0

  // Delete session-abc through the row menu's single action (renderRow uses session-abc).
  byClass(batchApp.renderRow(), 'dsh-sd-row--danger')[0].props.onClick()
  byClass(batchApp.renderDialog(), 'dsh-sd-button')[1].props.onClick()
  await flush()
  assert.equal(batchApp.renderDialog(), null)
  assert.match(textOf(batchApp.renderBar()), /1 selected/)
  assert.deepEqual(
    batchApp.calls.filter((call: any) => call.payload.action === 'delete').map((call: any) => call.payload.sessionId),
    ['session-abc'],
  )
})

console.log(results.join('\n'))
process.exit(results.some((line) => line.startsWith('FAIL')) ? 1 : 0)
