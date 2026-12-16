/**
 * Browser half: a "Delete session" row in the Session row menu that opens the
 * product's confirmation dialog and, when confirmed, removes the Session's
 * stored log, projection checkpoint, Workspace accounting slot, and pin or
 * archive marks through the Host route.
 *
 * It also watches the Session catalog so a row the Host deleted while its Agent
 * stayed in memory cannot remain visible after a list refresh.
 *
 * Hand-written Module Loader bundle: only `react` is requested from the page's
 * shared module table, and the dialog copies the shipped modal's markup, tokens,
 * and interaction contract instead of loading a Harness Client package.
 */
window.__ModuleLoader__.load({
  id: '@deslrey/dsh-session-delete',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace of this plugin's visible copy. */
    const NS = 'sessionDelete'
    /** Browser-relative route; resolved against the document base like other API routes. */
    const DELETE_ROUTE = 'api/session-delete/delete'
    /** Slot the built-in Session menu renders external rows into. */
    const MENU_SLOT = 'sidebar.workspaces.session.menu.item'
    /** Frame-wide floating layer that owns dialogs. */
    const OVERLAY_SLOT = 'shell.overlay'
    /** How long one delete request may take before the dialog reports an unknown outcome. */
    const REQUEST_TIMEOUT_MS = 20000
    /** How long the background ghost queries may take; they never block the UI. */
    const GHOST_REQUEST_TIMEOUT_MS = 8000

    /**
     * Session ids whose stored log this page deleted while their Agent stayed in
     * memory. Their rows must stay out of the list until the app restarts.
     */
    const knownGhosts = new Set()

    const en = {
      label: 'Delete session',
      'dialog.title': 'Delete session?',
      'dialog.desc': '“{title}” will be permanently removed: its stored log, cached projections, and pin or archive marks. Message attachments are kept. This cannot be undone.',
      'dialog.descNoTitle': 'This session will be permanently removed: its stored log, cached projections, and pin or archive marks. Message attachments are kept. This cannot be undone.',
      'dialog.cancel': 'Cancel',
      'dialog.confirm': 'Delete session',
      'dialog.close': 'Close',
      'dialog.deleting': 'Deleting session…',
      'dialog.blocked': 'This session still has work in progress. Stop its running turn or background tasks, then delete it again from the row menu.',
      'dialog.pendingRestart': 'The local data is deleted, and the session no longer appears in the sidebar or in search. Its in-memory copy is cleared when the app restarts.',
      'dialog.doneTitle': 'Session deleted',
      'dialog.failed': 'The session could not be deleted. Try again.',
      'dialog.timeout': 'The request timed out, so the outcome is unknown. Check the sidebar, then reload the window.',
      'dialog.refreshFailed': 'The session was deleted, but the list could not be refreshed. Reload the window to update it.',
    }
    const zh = {
      label: '删除会话',
      'dialog.title': '删除会话？',
      'dialog.desc': '将永久删除“{title}”的本地记录：会话日志、投影缓存以及置顶/归档标记。消息附件会保留，且无法撤销。',
      'dialog.descNoTitle': '将永久删除该会话的本地记录：会话日志、投影缓存以及置顶/归档标记。消息附件会保留，且无法撤销。',
      'dialog.cancel': '取消',
      'dialog.confirm': '删除会话',
      'dialog.close': '关闭',
      'dialog.deleting': '正在删除会话…',
      'dialog.blocked': '该会话仍有工作在进行。请先停止正在进行的对话或后台任务，再从菜单中重新删除。',
      'dialog.pendingRestart': '本地记录已删除，侧边栏与搜索结果里都不会再出现。该会话在本次运行中仍保留内存副本，重启应用后会彻底清除。',
      'dialog.doneTitle': '会话已删除',
      'dialog.failed': '删除失败，请重试。',
      'dialog.timeout': '请求超时，删除结果未知。请检查侧边栏，然后重新加载窗口。',
      'dialog.refreshFailed': '会话已删除，但会话列表刷新失败。请重新加载窗口。',
    }
    const ja = {
      label: 'セッションを削除',
      'dialog.title': 'セッションを削除しますか？',
      'dialog.desc': '「{title}」のローカル記録（保存ログ、投影キャッシュ、ピン留め・アーカイブの印）を完全に削除します。メッセージの添付ファイルは残ります。元に戻せません。',
      'dialog.descNoTitle': 'このセッションのローカル記録（保存ログ、投影キャッシュ、ピン留め・アーカイブの印）を完全に削除します。メッセージの添付ファイルは残ります。元に戻せません。',
      'dialog.cancel': 'キャンセル',
      'dialog.confirm': '削除',
      'dialog.close': '閉じる',
      'dialog.deleting': 'セッションを削除しています…',
      'dialog.blocked': 'このセッションには進行中の作業があります。実行中のターンやバックグラウンドタスクを停止してから、行メニューで削除し直してください。',
      'dialog.pendingRestart': 'ローカル記録は削除され、行も消えました。このセッションはアプリを再起動するまでメモリ上に残り、その後は完全に消えます。',
      'dialog.doneTitle': 'セッションを削除しました',
      'dialog.failed': 'セッションを削除できませんでした。もう一度お試しください。',
      'dialog.timeout': 'リクエストがタイムアウトしたため、結果は不明です。サイドバーを確認してからウィンドウを再読み込みしてください。',
      'dialog.refreshFailed': 'セッションは削除されましたが、一覧を更新できませんでした。ウィンドウを再読み込みしてください。',
    }
    const es = {
      label: 'Eliminar sesión',
      'dialog.title': '¿Eliminar la sesión?',
      'dialog.desc': '«{title}» se eliminará de forma permanente: su registro guardado, las proyecciones en caché y las marcas de fijado o archivo. Los archivos adjuntos de los mensajes se conservan. No se puede deshacer.',
      'dialog.descNoTitle': 'Esta sesión se eliminará de forma permanente: su registro guardado, las proyecciones en caché y las marcas de fijado o archivo. Los archivos adjuntos de los mensajes se conservan. No se puede deshacer.',
      'dialog.cancel': 'Cancelar',
      'dialog.confirm': 'Eliminar sesión',
      'dialog.close': 'Cerrar',
      'dialog.deleting': 'Eliminando la sesión…',
      'dialog.blocked': 'Esta sesión todavía tiene trabajo en curso. Detén el turno o las tareas en segundo plano y vuelve a eliminarla desde el menú de la fila.',
      'dialog.pendingRestart': 'Los datos locales están eliminados y la fila ya no aparece. Esta sesión conserva una copia en memoria hasta que reinicies la aplicación, y entonces desaparece del todo.',
      'dialog.doneTitle': 'Sesión eliminada',
      'dialog.failed': 'No se pudo eliminar la sesión. Inténtalo de nuevo.',
      'dialog.timeout': 'La solicitud agotó el tiempo de espera, así que el resultado es desconocido. Revisa la barra lateral y recarga la ventana.',
      'dialog.refreshFailed': 'La sesión se eliminó, pero no se pudo actualizar la lista. Recarga la ventana.',
    }
    const fr = {
      label: 'Supprimer la session',
      'dialog.title': 'Supprimer la session ?',
      'dialog.desc': '« {title} » sera supprimée définitivement : son journal enregistré, ses projections en cache et ses marques d’épinglage ou d’archivage. Les pièces jointes des messages sont conservées. Cette action est irréversible.',
      'dialog.descNoTitle': 'Cette session sera supprimée définitivement : son journal enregistré, ses projections en cache et ses marques d’épinglage ou d’archivage. Les pièces jointes des messages sont conservées. Cette action est irréversible.',
      'dialog.cancel': 'Annuler',
      'dialog.confirm': 'Supprimer la session',
      'dialog.close': 'Fermer',
      'dialog.deleting': 'Suppression de la session…',
      'dialog.blocked': 'Cette session a encore du travail en cours. Arrêtez le tour ou les tâches d’arrière-plan, puis supprimez-la à nouveau depuis le menu de la ligne.',
      'dialog.pendingRestart': 'Les données locales sont supprimées et la ligne a disparu. Cette session garde une copie en mémoire jusqu’au redémarrage de l’application, puis elle disparaît complètement.',
      'dialog.doneTitle': 'Session supprimée',
      'dialog.failed': 'La session n’a pas pu être supprimée. Réessayez.',
      'dialog.timeout': 'La requête a expiré, le résultat est donc inconnu. Vérifiez la barre latérale, puis rechargez la fenêtre.',
      'dialog.refreshFailed': 'La session a été supprimée, mais la liste n’a pas pu être actualisée. Rechargez la fenêtre.',
    }
    const de = {
      label: 'Sitzung löschen',
      'dialog.title': 'Sitzung löschen?',
      'dialog.desc': '„{title}“ wird endgültig entfernt: gespeichertes Protokoll, zwischengespeicherte Projektionen sowie Anheft- und Archivmarkierungen. Anhänge von Nachrichten bleiben erhalten. Das lässt sich nicht rückgängig machen.',
      'dialog.descNoTitle': 'Diese Sitzung wird endgültig entfernt: gespeichertes Protokoll, zwischengespeicherte Projektionen sowie Anheft- und Archivmarkierungen. Anhänge von Nachrichten bleiben erhalten. Das lässt sich nicht rückgängig machen.',
      'dialog.cancel': 'Abbrechen',
      'dialog.confirm': 'Sitzung löschen',
      'dialog.close': 'Schließen',
      'dialog.deleting': 'Sitzung wird gelöscht…',
      'dialog.blocked': 'In dieser Sitzung läuft noch Arbeit. Beenden Sie den laufenden Turn oder die Hintergrundaufgaben und löschen Sie sie dann erneut über das Zeilenmenü.',
      'dialog.pendingRestart': 'Die lokalen Daten sind gelöscht und die Zeile ist verschwunden. Diese Sitzung behält bis zum Neustart der App eine Kopie im Arbeitsspeicher und verschwindet danach vollständig.',
      'dialog.doneTitle': 'Sitzung gelöscht',
      'dialog.failed': 'Die Sitzung konnte nicht gelöscht werden. Bitte erneut versuchen.',
      'dialog.timeout': 'Die Anfrage ist abgelaufen, das Ergebnis ist unbekannt. Prüfen Sie die Seitenleiste und laden Sie das Fenster neu.',
      'dialog.refreshFailed': 'Die Sitzung wurde gelöscht, die Liste konnte aber nicht aktualisiert werden. Laden Sie das Fenster neu.',
    }
    const ru = {
      label: 'Удалить сессию',
      'dialog.title': 'Удалить сессию?',
      'dialog.desc': '«{title}» будет удалена безвозвратно: сохранённый журнал, кэшированные проекции и отметки закрепления и архива. Вложения сообщений сохранятся. Отменить это нельзя.',
      'dialog.descNoTitle': 'Эта сессия будет удалена безвозвратно: сохранённый журнал, кэшированные проекции и отметки закрепления и архива. Вложения сообщений сохранятся. Отменить это нельзя.',
      'dialog.cancel': 'Отмена',
      'dialog.confirm': 'Удалить сессию',
      'dialog.close': 'Закрыть',
      'dialog.deleting': 'Удаление сессии…',
      'dialog.blocked': 'В этой сессии ещё выполняется работа. Остановите текущий ход или фоновые задачи, затем удалите её снова через меню строки.',
      'dialog.pendingRestart': 'Локальные данные удалены, строка исчезла. До перезапуска приложения эта сессия остаётся в памяти, после чего исчезает окончательно.',
      'dialog.doneTitle': 'Сессия удалена',
      'dialog.failed': 'Не удалось удалить сессию. Попробуйте ещё раз.',
      'dialog.timeout': 'Запрос истёк, поэтому результат неизвестен. Проверьте боковую панель и перезагрузите окно.',
      'dialog.refreshFailed': 'Сессия удалена, но список не удалось обновить. Перезагрузите окно.',
    }
    const pt = {
      label: 'Excluir sessão',
      'dialog.title': 'Excluir a sessão?',
      'dialog.desc': '“{title}” será removida permanentemente: o registro salvo, as projeções em cache e as marcas de fixação ou arquivamento. Os anexos das mensagens são mantidos. Não é possível desfazer.',
      'dialog.descNoTitle': 'Esta sessão será removida permanentemente: o registro salvo, as projeções em cache e as marcas de fixação ou arquivamento. Os anexos das mensagens são mantidos. Não é possível desfazer.',
      'dialog.cancel': 'Cancelar',
      'dialog.confirm': 'Excluir sessão',
      'dialog.close': 'Fechar',
      'dialog.deleting': 'Excluindo a sessão…',
      'dialog.blocked': 'Esta sessão ainda tem trabalho em andamento. Pare o turno ou as tarefas em segundo plano e exclua novamente pelo menu da linha.',
      'dialog.pendingRestart': 'Os dados locais foram excluídos e a linha desapareceu. Esta sessão mantém uma cópia na memória até reiniciar o aplicativo, quando então desaparece por completo.',
      'dialog.doneTitle': 'Sessão excluída',
      'dialog.failed': 'Não foi possível excluir a sessão. Tente novamente.',
      'dialog.timeout': 'A solicitação expirou, então o resultado é desconhecido. Verifique a barra lateral e recarregue a janela.',
      'dialog.refreshFailed': 'A sessão foi excluída, mas a lista não pôde ser atualizada. Recarregue a janela.',
    }

    const STYLES = [
      /* Menu row: geometry and treatment copied from the shipped menu row. */
      '.dsh-sd-wrap{position:relative}',
      '.dsh-sd-separator{height:.5px;margin:3px 8px;background:var(--dsw-alias-border-l2)}',
      '.dsh-sd-row{display:flex;align-items:center;gap:6px;width:100%;min-height:34px;',
      'padding:6px 8px;border:none;border-radius:var(--dsw-radius-md);background:transparent;',
      'cursor:pointer;font-family:inherit;font-size:13px;line-height:20px;text-align:left;',
      'color:var(--dsw-alias-state-error-primary)}',
      '.dsh-sd-row:hover,.dsh-sd-row:focus-visible{',
      'background:var(--dsw-alias-interactive-bg-hover-danger);outline:none}',
      '.dsh-sd-icon{display:inline-flex;flex:none;width:14px;height:14px;align-items:center;justify-content:center}',
      '.dsh-sd-icon svg{width:14px;height:14px}',
      '.dsh-sd-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      /* Dialog: the shipped modal's mask, card, header, and footer metrics. */
      '.dsh-sd-layer{pointer-events:auto;position:fixed;inset:0;z-index:1000;display:flex;',
      'align-items:center;justify-content:center;padding:24px}',
      '.dsh-sd-mask{position:absolute;inset:0;background:var(--dsw-alias-bg-mask-1);',
      'backdrop-filter:var(--dsw-mask-blur)}',
      '.dsh-sd-dialog{box-sizing:border-box;position:relative;z-index:1;display:flex;flex-direction:column;',
      'gap:20px;width:min(380px,100%);padding:0 0 24px;overflow:hidden;',
      'border-radius:var(--dsw-radius-panel);background:var(--dsw-alias-bg-layer-2);',
      'box-shadow:var(--dsw-elevation-prominent)}',
      '.dsh-sd-dialog:focus{outline:none}',
      '.dsh-sd-header{display:flex;align-items:center;justify-content:space-between;',
      'gap:8px;padding:22px 14px 12px 24px}',
      '.dsh-sd-title{margin:0;font-size:16px;line-height:24px;font-weight:500;',
      'color:var(--dsw-alias-label-primary)}',
      '.dsh-sd-close{flex:none;display:inline-flex;align-items:center;justify-content:center;',
      'width:28px;height:28px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;',
      'cursor:pointer;color:var(--dsw-alias-label-secondary)}',
      '.dsh-sd-close:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsh-sd-description{margin:0;padding:0 24px;font-size:14px;line-height:22px;',
      'color:var(--dsw-alias-label-primary)}',
      '.dsh-sd-body{display:flex;flex-direction:column;min-width:0;margin-top:20px;padding:0 24px}',
      '.dsh-sd-status{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dsh-sd-problem{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}',
      '.dsh-sd-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:0 24px}',
      '.dsh-sd-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;',
      'gap:4px;height:36px;padding:0 14px;border:.5px solid transparent;',
      'border-radius:var(--dsw-radius-md);background:transparent;cursor:pointer;',
      'font-family:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);',
      'box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3)}',
      '.dsh-sd-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsh-sd-button:disabled{cursor:not-allowed;opacity:.4}',
      '.dsh-sd-button--danger:not(:disabled){color:var(--dsw-alias-state-error-primary)}',
    ].join('')

    // --- confirmation handoff between the menu row and the frame-wide dialog ---
    const confirmStore = { target: undefined, listeners: new Set() }
    /** Distinguishes one arming from the next, so stale dialog state never leaks. */
    let armNonce = 0

    /**
     * Arm or clear the confirmation dialog.
     * @param target - the captured Session, or undefined to close.
     */
    function setConfirmTarget(target) {
      confirmStore.target = target === undefined
        ? undefined
        : { sessionId: target.sessionId, title: target.title, nonce: ++armNonce }
      for (const listener of [...confirmStore.listeners]) listener()
    }

    /**
     * Subscribe one dialog instance to the armed target.
     * @returns the armed target, or undefined.
     */
    function useConfirmTarget() {
      const [value, setValue] = React.useState(confirmStore.target)
      React.useEffect(() => {
        const listener = () => { setValue(confirmStore.target) }
        confirmStore.listeners.add(listener)
        listener()
        return () => { confirmStore.listeners.delete(listener) }
      }, [])
      return value
    }

    /**
     * Resolve the page's Fetch carrier: a shell that hosts the Harness in another
     * execution context installs one before boot, and a served page has none.
     * @returns the Fetch-shaped function the page can use.
     */
    function pageFetch() {
      const carrier = globalThis.__DSH_TRANSPORT__?.fetch
      return typeof carrier === 'function'
        ? carrier
        : (input, init) => fetch(input, init)
    }

    /**
     * Post one request to the Host route and decode the answer.
     * @param payload - action body, such as `{ action: 'delete', sessionId }`.
     * @param timeoutMs - abort the wait after this many milliseconds.
     * @returns the decoded Host answer.
     */
    async function requestHost(payload, timeoutMs = REQUEST_TIMEOUT_MS) {
      const url = new URL(DELETE_ROUTE, document.baseURI)
      const controller = new AbortController()
      const timer = setTimeout(() => { controller.abort() }, timeoutMs)
      try {
        const response = await pageFetch()(url.href, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          credentials: 'same-origin',
          signal: controller.signal,
        })
        const text = await response.text()
        let value
        try {
          value = JSON.parse(text)
        } catch {
          throw new Error(`unreadable answer (HTTP ${response.status})`)
        }
        if (response.status !== 200 || typeof value !== 'object' || value === null) {
          throw new Error(`request refused (HTTP ${response.status})`)
        }
        return value
      } finally {
        clearTimeout(timer)
      }
    }

    /**
     * Ask the Host to delete one Session.
     * @param sessionId - Session to delete.
     * @returns the decoded Host answer.
     */
    function requestDelete(sessionId) {
      return requestHost({ action: 'delete', sessionId })
    }

    /**
     * Draw the row's destructive glyph.
     * @returns a 14px trash-can icon.
     */
    function trashIcon() {
      return h('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' },
        h('path', {
          d: 'M2.9 4.3h10.2M6.2 4.3V3.1a1 1 0 0 1 1-1h1.6a1 1 0 0 1 1 1v1.2M4.7 4.3l.6 8.5a1.2 1.2 0 0 0 1.2 1.1h3a1.2 1.2 0 0 0 1.2-1.1l.6-8.5M6.7 6.9v4.3M9.3 6.9v4.3',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    /**
     * Draw the dialog's close glyph.
     * @returns a 14px cross icon.
     */
    function closeIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': 'true' },
        h('path', {
          d: 'M3.6 3.6l8.8 8.8M12.4 3.6l-8.8 8.8',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
        }),
      )
    }

    /**
     * One Session menu row: captures the Session and hands it to the dialog.
     * @param props - captured Session, menu dismissal hook, locale translator, and opener.
     * @returns the menu row.
     */
    function SessionDeleteRow(props) {
      const { sessionId, displayTitle, useMenuOpenState, t, openConfirm } = props
      const [, setMenuOpen] = useMenuOpenState()
      const onSelect = () => {
        // Close the menu first: the dialog owns the rest of the interaction.
        setMenuOpen(false)
        openConfirm({
          sessionId,
          title: typeof displayTitle === 'string' ? displayTitle.trim() : '',
        })
      }
      return h('div', { className: 'dsh-sd-wrap' },
        h('div', { className: 'dsh-sd-separator', role: 'separator' }),
        h('button', {
          type: 'button',
          role: 'menuitem',
          className: 'dsh-sd-row',
          onClick: onSelect,
        },
          h('span', { className: 'dsh-sd-icon', 'aria-hidden': 'true' }, trashIcon()),
          h('span', { className: 'dsh-sd-label' }, t('label')),
        ),
      )
    }

    /**
     * The confirmation dialog, rendered into the frame-wide overlay layer.
     *
     * It mirrors the shipped Workspace-removal dialog: a cancel-first footer, a
     * danger-coloured destructive button, a `status` line while working, and an
     * `alert` line for failures. Running work keeps its explanation and offers
     * no doomed retry from behind the modal.
     * @param props - locale translator and the Client Session service.
     * @returns the dialog, or null while nothing is armed.
     */
    function SessionDeleteDialog(props) {
      const { t, sessions } = props
      const target = useConfirmTarget()
      const [view, setView] = React.useState({ nonce: null, status: 'idle', message: null })
      const [lingering, setLingering] = React.useState(null)
      const cancelRef = React.useRef(null)
      const dialogRef = React.useRef(null)

      const armed = target !== undefined
      const open = armed || lingering !== null
      // A state entry belongs to exactly one arming: a newer target starts idle.
      const status = armed && view.nonce === target.nonce ? view.status : 'idle'
      const busy = status === 'busy'
      const blocked = status === 'blocked'
      const failed = status === 'failed'

      const close = () => {
        if (busy) return
        setConfirmTarget(undefined)
        setLingering(null)
      }

      const confirm = async () => {
        if (!armed || busy || blocked) return
        const { sessionId, nonce } = target
        setView({ nonce, status: 'busy', message: null })
        try {
          const result = await requestDelete(sessionId)
          // `not-found` means the local data is already gone: the user's goal holds.
          if (result.ok === true || result.reason === 'not-found') {
            // The delete is irreversible, so report the one shadow it can leave:
            // a retained Agent keeps the session in memory until this run ends.
            const pendingRestart = result.pendingRestart === true
            if (pendingRestart) knownGhosts.add(sessionId)
            // A retained session is removed from every list by the Host's
            // removal broadcast; refreshing would only add its memory copy back.
            setConfirmTarget(undefined)
            setLingering(pendingRestart
              ? { title: t('dialog.doneTitle'), text: t('dialog.pendingRestart') }
              : null)
            if (pendingRestart) return
            try {
              await sessions.refresh()
            } catch {
              setLingering({ title: t('dialog.doneTitle'), text: t('dialog.refreshFailed') })
            }
            return
          }
          if (result.reason === 'busy') {
            setView({ nonce, status: 'blocked', message: null })
            return
          }
          console.warn('[session-delete] delete refused:', result.reason, result.message)
          setView({ nonce, status: 'failed', message: null })
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') {
            setView({ nonce, status: 'failed', message: 'timeout' })
            return
          }
          console.warn('[session-delete] delete request failed:', error)
          setView({ nonce, status: 'failed', message: null })
        }
      }

      // Auto-focus the safe action on open, keep Tab inside the card, and close
      // on Escape while idle.
      React.useEffect(() => {
        if (!open) return
        const element = cancelRef.current
        if (element !== null) element.focus()
        const onKeyDown = (event) => {
          if (event.key === 'Tab') {
            const card = dialogRef.current
            if (card === null) return
            const focusable = Array.from(card.querySelectorAll('button:not(:disabled)'))
            if (focusable.length === 0) return
            const first = focusable[0]
            const last = focusable[focusable.length - 1]
            const active = document.activeElement
            if (event.shiftKey && (active === first || !card.contains(active))) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && (active === last || !card.contains(active))) {
              event.preventDefault()
              first.focus()
            }
            return
          }
          if (event.key !== 'Escape') return
          event.preventDefault()
          if (busy) return
          setConfirmTarget(undefined)
          setLingering(null)
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => { document.removeEventListener('keydown', onKeyDown, true) }
      }, [open, busy])

      if (!open) return null

      const title = armed && target.title !== '' ? target.title : ''
      const dialogTitle = lingering !== null ? lingering.title : t('dialog.title')
      const description = lingering !== null
        ? null
        : title === ''
          ? t('dialog.descNoTitle')
          : t('dialog.desc', { title })

      const body = lingering !== null
        ? h('div', { className: 'dsh-sd-status', role: 'status' }, lingering.text)
        : busy
          ? h('div', { className: 'dsh-sd-status', role: 'status' }, t('dialog.deleting'))
          : blocked
            ? h('div', { className: 'dsh-sd-problem', role: 'alert' }, t('dialog.blocked'))
            : failed
              ? h('div', { className: 'dsh-sd-problem', role: 'alert' },
                view.message === 'timeout' ? t('dialog.timeout') : t('dialog.failed'))
              : null

      const buttons = lingering !== null
        ? [h('button', {
          key: 'close',
          ref: cancelRef,
          type: 'button',
          className: 'dsh-sd-button',
          onClick: close,
        }, t('dialog.close'))]
        : [
          h('button', {
            key: 'cancel',
            ref: cancelRef,
            type: 'button',
            className: 'dsh-sd-button',
            disabled: busy,
            onClick: close,
          }, t('dialog.cancel')),
          h('button', {
            key: 'confirm',
            type: 'button',
            className: 'dsh-sd-button dsh-sd-button--danger',
            disabled: busy || blocked,
            onClick: () => { void confirm() },
          }, t('dialog.confirm')),
        ]

      return h('div', {
        className: 'dsh-sd-layer',
        role: 'presentation',
      },
        h('div', { className: 'dsh-sd-mask', 'aria-hidden': 'true', onClick: close }),
        h('div', {
          ref: dialogRef,
          className: 'dsh-sd-dialog',
          tabIndex: -1,
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': dialogTitle,
          'aria-describedby': description === null ? undefined : 'dsh-session-delete-desc',
        },
          h('div', { className: 'dsh-sd-header' },
            h('h2', { className: 'dsh-sd-title' }, dialogTitle),
            h('button', {
              type: 'button',
              className: 'dsh-sd-close',
              'aria-label': t('dialog.close'),
              disabled: busy,
              onClick: close,
            }, closeIcon()),
          ),
          description === null ? null : h('p', { id: 'dsh-session-delete-desc', className: 'dsh-sd-description' }, description),
          body === null ? null : h('div', { className: 'dsh-sd-body' }, body),
          h('div', { className: 'dsh-sd-footer' }, buttons),
        ),
      )
    }

    return {
      inject: ['slots', 'locale', 'sessions'],
      /**
       * Install the stylesheet, the dictionaries, the menu row, and the dialog.
       * @param ctx - browser plugin context.
       */
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-dsh-session-delete', '')
          style.textContent = STYLES
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'session-delete: styles')

        ctx.effect(() => ctx.locale.register(NS, { en, zh, ja, es, fr, de, ru, pt }), 'session-delete: dictionaries')

        ctx.slots.inject(MENU_SLOT, () => ctx.slots.register({
          name: MENU_SLOT,
          id: 'session-delete',
          order: 500,
          locale: NS,
          inject: () => ({ openConfirm: setConfirmTarget }),
        }, SessionDeleteRow))

        ctx.slots.inject(OVERLAY_SLOT, () => ctx.slots.register({
          name: OVERLAY_SLOT,
          id: 'session-delete-confirm',
          order: 100,
          locale: NS,
          inject: () => ({ sessions: ctx.sessions }),
        }, SessionDeleteDialog))

        // A Session deleted while its Agent stays in memory can come back into
        // the list on a later refresh. Watch the catalog and ask the Host to take
        // the row away again whenever a known ghost reappears, so no row is ever
        // shown for a log that no longer exists.
        ctx.effect(() => {
          const list = ctx.sessions?.list
          if (list === undefined || typeof list.getSnapshot !== 'function' || typeof list.subscribe !== 'function') {
            return undefined
          }
          let disposed = false
          const inFlight = new Set()

          const suppressPresent = () => {
            if (disposed) return
            let state
            try {
              state = list.getSnapshot()
            } catch {
              return
            }
            const present = []
            for (const id of knownGhosts) {
              if (inFlight.has(id)) continue
              if (state.byId[id] !== undefined || state.ids.includes(id)) present.push(id)
            }
            if (present.length === 0) return
            for (const id of present) inFlight.add(id)
            requestHost({ action: 'suppress', sessionIds: present }, GHOST_REQUEST_TIMEOUT_MS)
              .catch(() => {})
              .finally(() => {
                for (const id of present) inFlight.delete(id)
              })
          }

          const loadGhosts = async () => {
            try {
              const result = await requestHost({ action: 'ghosts' }, GHOST_REQUEST_TIMEOUT_MS)
              if (disposed || result?.ok !== true || !Array.isArray(result.ghosts)) return
              for (const id of result.ghosts) if (typeof id === 'string') knownGhosts.add(id)
              suppressPresent()
            } catch {
              // Best effort: the Host's own reconciliation still cleans up later.
            }
          }

          let unsubscribe
          try {
            unsubscribe = list.subscribe(suppressPresent)
          } catch {
            return undefined
          }
          void loadGhosts()
          return () => {
            disposed = true
            try {
              if (typeof unsubscribe === 'function') unsubscribe()
            } catch {
              // The store is already gone with the page.
            }
          }
        }, 'session-delete: deleted-session row watcher')
      },
    }
  },
})
