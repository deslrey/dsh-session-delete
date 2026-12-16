# Delete session

Adds **Delete session** to every Session row's `…` menu in the sidebar and
removes the conversation from this machine when you confirm.

## Install

Requires DeepSeek Harness 0.3.x (`engines.dsh: ^0.3.0-rc.2`), Node.js 24, and
the JSONL Session persistence backend. A deployment that stores Sessions in
SQLite (`@deepseek-ai/dsh-session-persistence-sqlite`) exposes no per-Session
file for this plugin to remove; the delete is refused cleanly and nothing is
touched.

The package is written in TypeScript and built before use: the profile links
this repository and its exports point at `lib/`.

```sh
npm ci
npm run build
```

Then add this repository directory to a profile — desktop app **Plugins → Add
plugin**, or `dsh plugin --profile <profile> add <path-to-this-repo>`. Restart
DSH when the plugin manager asks for it. After later pulls, run
`npm ci && npm run build` again and restart (Host-half code changes need a
restart).

The Host half has no runtime dependencies; the browser half requests only
`react` from the page's frozen module table. `dsh.bundle` inserts the
`session-delete` row through `cordis.patch.yml`, and `dsh.client` serves the
Module Loader bundle.

## Highlights

- Built and checked against DSH 0.3.0-rc.2 — the 0.3 Session stack (`ctx.sessions`,
  the `workspace/session-activity` admission seam, the `api-session/removed`
  event, the `session_projcache` storage domain).
- Running work is refused through the same admission seam the built-in Archive
  asks; an idle Session that was merely opened earlier is still deletable.
- Deletion is verified and safe on failure: generation files are removed
  oldest-first so a failure keeps the current readable log, and any failed
  removal rolls back the archive mark it added.
- The row leaves every list immediately, and rows that a later refresh brings
  back are suppressed again; leftovers of earlier deletes are reconciled at
  startup.
- The confirmation dialog follows the shipped modal's focus, Escape, and ARIA
  contract; its copy is localized into eight languages (en, zh, ja, es, fr, de,
  ru, pt).
- **Multi-select batch delete**: the row menu enters multi-select mode, row
  checkboxes (Shift+click for a range) feed a floating bar, and one confirmed
  batch deletes the selected sessions in order with progress. Failed sessions
  stay selected and are listed with their reason so the batch can be retried.

## What it removes

Deleting a session removes all local state that names it:

- the stored Session log — every canonical JSONL generation file in the
  session's own directory (`session.jsonl`, `session.v3.jsonl.zstd`, …), and the
  directory itself once it is empty; foreign files in that directory are left
  alone;
- the cached projection checkpoint (`session_projcache` record);
- the session's accounting slot in every Workspace;
- pin and archive marks that still name the id;
- the row itself: the plugin broadcasts the Session-controller
  `api-session/removed` event, the same one a disposed Session emits, so every
  open page drops the row from the sidebar, the command palette, and search.

After a delete the Session's log, projections, lists, Workspace slot, and marks
are gone.

## How to use it

1. Open the `…` menu of a Session row in the sidebar (or right-click the row).
2. Choose **删除会话** / **Delete session**.
3. The confirmation dialog names the Session and lists what disappears; choose
   **取消 / Cancel** to keep it, or **删除会话 / Delete session** to delete it.

The dialog opens with focus on Cancel, closes on Escape, the × button, or a click
on the mask, and cannot confirm twice. It mirrors the shipped Workspace-removal
dialog: a status line while the request runs, a red explanation when the Host
refuses, and a notice if the list could not be refreshed afterwards. The deletion
itself cannot be undone.

### Batch delete (multi-select)

1. Open a Session row's `…` menu and choose **Multi-select** (the menu row above
   **Delete session**). The menu row toggles to **Exit multi-select** while the
   mode is on.
2. Tick sessions with the checkbox in the row's leading cell. Rows whose leading
   cell is not rendered (a status dot or an archived row) offer the same checkbox
   in the hover action strip instead. Shift+click adds every session between the
   last ticked row and the clicked row, in sidebar order.
3. The floating bar shows **N selected**; choose **Delete selected (N)**. The
   dialog lists the selected sessions and asks for confirmation, then deletes them
   one by one, showing progress.
4. Successful sessions leave the selection. Sessions that were refused because
   work is still running, failed, or timed out stay selected and are listed with
   their reason, so the batch can be retried; **Delete selected** then only
   processes them. **Clear selection** empties the selection without leaving the
   mode, and **Exit multi-select** leaves it.

The batch is not atomic: each session goes through the same single-delete route
and checks as the row action. A session that fails does not stop the others.

## Limitations

- **Running work blocks deletion.** A session whose turn is running, or that
  still has running subagents, background jobs, or active scheduled tasks, is
  refused until that work stops. This is the same check the built-in Archive
  applies — merely having opened the session earlier does not block it.
- **A session you opened in this app run keeps an in-memory copy.** DSH keeps
  the Agent of any session it has opened for the rest of the run, and no public
  API releases it. The stored log, projections, Workspace slot, and every list
  row are removed immediately (the row is broadcast away and a page watcher
  re-suppresses it if a later refresh brings it back), and the whole session is
  cleared when the app restarts. The dialog says so when that applies.
- **Leftovers of earlier deletes are reconciled automatically.** Eight seconds
  after the app starts, the plugin drops rows of ghost sessions whose log is
  gone, orphan projection-cache records, and stale archive or pin marks, and
  detaches their Workspace accounting. A light pass keeps watching the live rows
  every two minutes, because a later list refresh can bring a ghost row back and
  no Host event reports a vanished log.
- **Shared attachments are not deleted.** Message images and files are stored
  once per installation by content hash and may be used by other sessions, so
  they stay.
- **Subagent child sessions keep their own logs.** The sidebar never lists them,
  so they are not deleted with their parent.
- **Only the stored session is touched.** Other sessions, the workspace folder,
  and your project files are never modified.
- **Multi-select seats follow the host's row layout.** The leading checkbox is
  rendered only on idle, non-archived rows; a row with a status dot or an archive
  mark offers the checkbox in its hover action strip. There is no select-all and
  no undo; the batch confirmation lists the titles before anything is deleted.
- Deleting the workspace itself still leaves its sessions in place; remove them
  with this menu one by one.

## Implementation

- Host half (`src/server/`, built to `lib/index.js`) registers one authenticated
  `POST /api/session-delete/delete` route on the Connection Fetch channel with
  three actions:
  - `delete` — checks running work through the `workspace/session-activity`
    waterfall (the Archive admission seam); archives a Session that is still in
    memory so its row is hidden and it can run no further step; removes only
    this Session's canonical generation files and verifies none remain (a failed
    removal rolls the archive back and reports the failure); drops the
    projection-cache record, the Workspace accounting slot, and stale pin or
    archive marks; then broadcasts `api-session/removed`.
  - `ghosts` — lists live Sessions whose stored log no longer exists.
  - `suppress` — re-broadcasts removal for the ghost ids a page still shows.
- The Host also reconciles at startup (8 s after activation) and every two
  minutes afterwards: ghost rows, orphan cache records, stale archive/pin marks,
  and Workspace accounting slots of deleted Sessions.
- Browser half (`src/client/`, built to `lib/client.js`) is a Module Loader
  bundle generated by `tsdown` and wrapped in the factory contract
  (`window.__ModuleLoader__.load`). It registers the menu rows into
  `sidebar.workspaces.session.menu.item`, the multi-select checkboxes into
  `sidebar.session.row.leading` and `sidebar.workspaces.session.row.action`, the
  batch bar and confirmation dialog into the frame-wide `shell.overlay` layer,
  calls the route, and watches `ctx.sessions.list` so a
  deleted-but-still-in-memory Session never keeps a row. Multi-select state lives
  in `src/client/batch.ts`; a batch deletes one Session per request through the
  same `delete` action, sequentially, and reports each outcome.
- `src/shared/protocol.ts` holds the wire request/answer types and route path so
  the two halves cannot drift; `src/server/ports.ts` and
  `src/client/context.ts` are narrow structural types of the Host members the
  plugin touches, so it carries no runtime dependency on a DSH package.
- The build (`tsdown.config.ts`) leaves `react` external to the page's module
  table, inlines everything else, and fails if any Node builtin or non-platform
  `@deepseek-ai/*` import would enter the browser bundle. Declarations come from
  `tsc -p tsconfig.build.json` into `lib/types/`.

## Development

Requires Node.js 24 (this repository's tests run TypeScript directly through
Node's type stripping).

```sh
npm ci            # install build tooling (typescript, tsdown, @types/*)
npm run typecheck # tsc --noEmit over src/, tests/, and the build config
npm run build     # tsdown + tsc declarations -> lib/
npm test          # builds, then runs both harnesses against lib/
```

`tests/host.test.ts` drives the Host route against temporary session directories
with stubbed Host services (cold/live delete, running-work refusal, archive
rollback, failed removal, ghost listing/suppression, startup reconciliation);
`tests/client.test.ts` drives the built browser bundle with a stub React and
fetch (single dialog flow, refusal, timeout, ghost watcher, multi-select
checkboxes and Shift range, batch order/progress/retry, retained-ghost
suppression). `.github/workflows/test.yml` runs typecheck, build, and tests on
pushes and pull requests.

## License

MIT — see [LICENSE](LICENSE).

---

# 删除会话

在侧边栏每个会话行的 `…` 菜单里加入 **删除会话**，确认后会把这段对话在本机
彻底删掉。

## 安装

需要 DeepSeek Harness 0.3.x（`engines.dsh: ^0.3.0-rc.2`）、Node.js 24，并使用
JSONL 会话持久化后端。若部署改用 SQLite
（`@deepseek-ai/dsh-session-persistence-sqlite`），快照里没有可删除的单会话文件，
插件会明确拒绝且不改动任何数据。

包是 TypeScript 源码，使用前先构建：profile 链接的是本仓库，导出指向 `lib/`。

```sh
npm ci
npm run build
```

然后把本仓库目录加到 profile：桌面端 **插件 → 添加插件**，或
`dsh plugin --profile <profile> add <本仓库路径>`。插件管理器要求时重启 DSH。
之后每次拉取更新，重新执行 `npm ci && npm run build` 并重启（Host 侧代码改动
需要重启生效）。

Host 侧没有运行时依赖；浏览器侧只从页面冻结的模块表请求 `react`。
`dsh.bundle` 通过 `cordis.patch.yml` 插入 `session-delete` 行，`dsh.client`
提供 Module Loader bundle。

## 亮点

- 面向 DSH 0.3.0-rc.2 开发并核对：使用 0.3 的会话栈（`ctx.sessions`、
  `workspace/session-activity` 准入接缝、`api-session/removed` 事件、
  `session_projcache` 存储域）。
- 运行中的工作沿用内置“归档”的同一套活动准入检查；仅仅“以前打开过”的空闲会话
  仍然可以删除。
- 删除有校验、失败可回滚：世代文件按旧到新删除，中途失败仍保留当前可读日志；
  任何删除失败都会回滚刚加的归档标记。
- 行会立刻从所有列表移除；后续刷新把它带回时会再次抑制；启动时还会对账清理
  更早删除留下的残留。
- 确认对话框沿用出厂模态框的焦点、Esc 与 ARIA 行为；文案本地化为 8 种语言
  （en、zh、ja、es、fr、de、ru、pt）。
- **多选批量删除**：会话行菜单可进入多选模式，行内勾选框（Shift+点击选范围）汇入
  底部浮条；确认一次即按顺序删除所选会话并显示进度。失败或仍在运行的会话会保留在
  多选中，并列出原因，方便重试。

## 会删除什么

删除一个会话时，会移除所有指向它的本地状态：

- 已存储的会话日志——该会话目录下全部规范世代文件（`session.jsonl`、
  `session.v3.jsonl.zstd` 等），目录空掉后一并删除；目录里的外来文件保持不动；
- 投影缓存检查点（`session_projcache` 记录）；
- 各工作区里给该会话记的账（`sessionIds` 槽位）；
- 仍指向该 id 的置顶/归档标记；
- 列表中的那一行：插件广播会话控制器自己的 `api-session/removed` 事件（与会话销毁
  时相同），所有打开的页面都会把行从侧边栏、命令面板与搜索里移除。

删除完成后，日志、投影、列表、工作区槽位与标记都不再存在。

## 使用方法

1. 在侧边栏某个会话行上打开 `…` 菜单（或右键该行）。
2. 选择 **删除会话**。
3. 确认对话框会写明该会话及将被删除的内容；选 **取消** 保留会话，选 **删除会话**
   执行删除。

对话框打开时焦点落在“取消”上，Esc、右上角 × 或点击遮罩都能关闭，且不会重复提交。
它沿用出厂“删除工作区”对话框的形态：请求进行中有状态行，Host 拒绝时显示红色说明，
列表刷新失败时会提示重新加载窗口。删除本身不可撤销。

### 批量删除（多选）

1. 打开某个会话行的 `…` 菜单，选择 **多选**（在 **删除会话** 上面一行）。多选模式
   开启时该行会变成 **退出多选**。
2. 用行首的勾选框选择会话。行首格不渲染的行（有状态点或已归档的行）改用悬停时的
   行尾按钮区里的勾选框。按住 Shift 点击，会按侧边栏顺序把“上次勾选的行”到“本次
   点击的行”之间全部选中。
3. 底部浮条显示 **已选 N 个会话**；点 **删除所选 (N)**，对话框会列出这些会话并二次
   确认，随后逐个删除并显示进度。
4. 删除成功的会话会退出选中；因仍有工作在进行而被拒绝、删除失败或超时的会话会保留
   在选中状态并列出原因，可直接重试（此时 **删除所选** 只处理它们）。**清除选择**
   只清空选择、不退出模式；**退出多选** 才会退出模式。

批量删除不是原子操作：每个会话都走与单条删除相同的路由和检查；一个会话失败不会中断
其余会话。

## 限制

- **有工作在跑的会话会被拒绝删除**：会话本身在跑一轮对话，或还有运行中的子代理、
  后台任务、自动化定时任务时，会先被拒绝，等工作停下再删。这与内置“归档”用的是
  同一套活动检查——仅仅是“以前打开过这个会话”不会阻止删除。
- **本次运行中打开过的会话会保留内存副本**：DSH 会把打开过的会话 Agent 一直留在
  内存里直到退出，没有公开 API 能释放它。本地日志、投影缓存、工作区槽位和所有
  列表行都会立即移除（广播移除事件，页面还会监听列表，刷新把行带回来时再次移除），
  重启应用后整个会话彻底清除；这种情况对话框会明确说明。
- **更早删除留下的残渣会自动对账**：应用启动 8 秒后，插件会清掉日志已不存在的
  “幽灵会话”的列表行、孤儿投影缓存记录、失效的归档/置顶标记，并解除其工作区记账；
  之后每两分钟还会做一次轻量检查，因为后续的列表刷新可能把幽灵行带回来，而 Host
  没有事件能报告日志已被删除。
- **共享附件不会被删除**：消息图片与文件按内容哈希整机只存一份，可能被其他
  会话复用，因此保留。
- **子会话保留自己的日志**：子代理会话从不出现在侧边栏，也不会随父会话一起删除。
- **只动已存储的会话**：其他会话、工作区目录和你的项目文件都不会被修改。
- **多选勾选框受宿主行布局限制**：行首勾选框只在空闲且未归档的行上渲染；有状态点或
  已归档的行在悬停按钮区提供兜底勾选框。没有全选，也没有撤销；批量确认框会先列出
  会话标题。

## 实现

- Host 侧（`src/server/`，构建为 `lib/index.js`）在 Connection Fetch 通道上注册
  一个已认证的 `POST /api/session-delete/delete` 路由，支持三种动作：
  - `delete`：通过 `workspace/session-activity` waterfall（归档准入接缝）检查活动；
    仍在内存中的会话先归档以隐藏行并阻止继续执行；只删除该会话目录的规范世代文件并
    校验没有残留（失败则回滚归档并报错）；清投影缓存、工作区记账槽位与失效的
    置顶/归档标记；最后广播 `api-session/removed`。
  - `ghosts`：列出日志已不存在的内存会话。
  - `suppress`：对页面仍在显示的幽灵 id 再次广播移除。
- Host 侧还会在启动后 8 秒以及之后每两分钟对账：幽灵行、孤儿缓存记录、失效的
  归档/置顶标记，以及已删除会话的工作区记账槽位。
- 浏览器侧（`src/client/`，构建为 `lib/client.js`）由 `tsdown` 生成，并包进
  `window.__ModuleLoader__.load` 的工厂契约：向
  `sidebar.workspaces.session.menu.item` 注册菜单行，向
  `sidebar.session.row.leading` 与 `sidebar.workspaces.session.row.action` 注册多选
  勾选框，向整帧浮层 `shell.overlay` 注册批量浮条与确认对话框，调用该路由，并监听
  `ctx.sessions.list`，确保“已删除但仍在内存”的会话不会继续留在列表里。多选状态
  在 `src/client/batch.ts`；批量删除对每个会话各发一次同样的 `delete` 请求，按顺序
  执行并逐个汇报结果。
- `src/shared/protocol.ts` 定义两半共用的路由路径与请求/应答类型；`src/server/ports.ts`
  与 `src/client/context.ts` 是插件实际用到的 Host 成员的窄结构类型，因此不依赖任何
  DSH 运行时包。
- 构建（`tsdown.config.ts`）把 `react` 留给页面的模块表、其余全部内联；若有 Node
  内建模块或非平台表的 `@deepseek-ai/*` 值导入进入浏览器 bundle，构建直接失败。
  类型声明由 `tsc -p tsconfig.build.json` 输出到 `lib/types/`。

## 开发

需要 Node.js 24（本仓库的测试通过 Node 的类型剥离直接运行 TypeScript）。

```sh
npm ci            # 安装构建工具（typescript、tsdown、@types/*）
npm run typecheck # 对 src/、tests/ 与构建配置执行 tsc --noEmit
npm run build     # tsdown + tsc 声明 -> lib/
npm test          # 先构建，再对 lib/ 运行两套测试
```

`tests/host.test.ts` 用临时会话目录和桩服务驱动 Host 路由（冷/热删除、运行中拒绝、
归档回滚、删除失败、幽灵查询/抑制、启动对账）；`tests/client.test.ts` 用桩 React 与
fetch 驱动构建后的浏览器 bundle（单条对话框流程、拒绝、超时、幽灵监听、多选勾选框
与 Shift 范围、批量顺序/进度/重试、已删除但仍留在内存的会话的再次抑制）。
`.github/workflows/test.yml` 在 push 与 PR 时运行类型检查、构建与测试。

## 许可

MIT — 见 [LICENSE](LICENSE)。
