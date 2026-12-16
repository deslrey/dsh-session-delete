/**
 * All visible copy of the browser half, in the host's eight built-in languages.
 *
 * Dictionaries are registered under one locale namespace and read through the
 * `t` the slot injects. `COPY_KEYS` and `Copy` make every dictionary carry the
 * full key set; a missing translation is a type error, not a blank label.
 */

/** Every copy key this plugin renders. */
export const COPY_KEYS = [
  'label',
  'dialog.title',
  'dialog.desc',
  'dialog.descNoTitle',
  'dialog.cancel',
  'dialog.confirm',
  'dialog.close',
  'dialog.deleting',
  'dialog.blocked',
  'dialog.pendingRestart',
  'dialog.doneTitle',
  'dialog.failed',
  'dialog.timeout',
  'dialog.refreshFailed',
] as const

/** One copy key; see {@link COPY_KEYS}. */
export type CopyKey = (typeof COPY_KEYS)[number]

/** One complete dictionary. */
export type Copy = Record<CopyKey, string>

/** Languages the dictionaries cover; these match the host's built-in locale ids. */
export type LocaleCode = 'en' | 'zh' | 'ja' | 'es' | 'fr' | 'de' | 'ru' | 'pt'

/** The translator the slot injects under the plugin's locale namespace. */
export type Translate = (key: CopyKey, values?: Readonly<Record<string, string>>) => string

const en: Copy = {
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

const zh: Copy = {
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

const ja: Copy = {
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

const es: Copy = {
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

const fr: Copy = {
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

const de: Copy = {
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

const ru: Copy = {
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

const pt: Copy = {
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

/** Every dictionary, keyed by locale id; registered under the plugin's namespace. */
export const DICTIONARIES: Record<LocaleCode, Copy> = { en, zh, ja, es, fr, de, ru, pt }
