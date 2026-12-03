import { RotateCcw, Trash2 } from 'lucide-react'
import { useTrashDialog } from '../../composables/Trash/useTrashDialog'
import { trashMessages, type TrashEntry, type TrashResult } from '../../utils/Trash/trash'

const time = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'medium', timeStyle: 'short' })

export function TrashPanel({ entries, result }: { entries: TrashEntry[] | null; result?: TrashResult }) {
  const { dialog, entry, input, setInput, open, close, expected, selected, canSubmit } = useTrashDialog(entries ?? [])
  const action = entry ? 'Удалить окончательно' : 'Очистить корзину'
  const success = result === 'deleted' || result === 'emptied' || result === 'restored'

  return (
    <>
      {result && <p className={success ? 'dash-notice' : 'dash-alert'} role={success ? 'status' : 'alert'}>{trashMessages[result]}</p>}
      <section className="project-info-card trash-panel" aria-labelledby="trash-list-title">
        <div className="trash-toolbar">
          <h2 id="trash-list-title">Удалённые проекты</h2>
          {entries && entries.length > 0 && <button className="project-delete-button" type="button" onClick={() => open(null)}><Trash2 size={16} /> Очистить корзину</button>}
        </div>
        {entries === null ? <p className="dash-muted">Не удалось прочитать корзину Dev-ВМ.</p> : entries.length ? (
          <ul className="project-info-list">
            {entries.map(project => (
              <li key={project.id}>
                <div><strong>{project.name}</strong><time dateTime={new Date(project.archivedAt * 1000).toISOString()}>{time.format(project.archivedAt * 1000)} МСК</time></div>
                <div className="trash-row-actions">
                  <form method="post" action="/trash">
                    <input type="hidden" name="entry" value={project.id} />
                    <button className="refresh-button" type="submit" name="action" value="restore" aria-label={`Восстановить: ${project.name}`}><RotateCcw size={15} /> Восстановить</button>
                  </form>
                  <button className="project-delete-button" type="button" onClick={() => open(project)} aria-label={`Удалить окончательно: ${project.name}`}><Trash2 size={15} /> Удалить</button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="dash-muted">Корзина пуста.</p>}
      </section>
      <dialog ref={dialog} className="project-delete-dialog" aria-labelledby="trash-dialog-title" aria-describedby="trash-dialog-description">
        <form method="post" action="/trash">
          <h2 id="trash-dialog-title">{action}</h2>
          <p id="trash-dialog-description">{entry ? <>Файлы проекта <strong>{entry.name}</strong> будут удалены без возможности восстановления.</> : <>Все показанные проекты ({selected.length}) будут удалены без возможности восстановления.</>}</p>
          <label htmlFor="trash-confirmation">Введите <strong>{expected}</strong></label>
          <input id="trash-confirmation" name="confirmation" value={input} onChange={event => setInput(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
          <input type="hidden" name="action" value={entry ? 'purge' : 'empty'} />
          {selected.map(project => <input key={project.id} type="hidden" name="entry" value={project.id} />)}
          <div className="project-delete-actions">
            <button type="button" className="refresh-button" onClick={close}>Отмена</button>
            <button type="submit" className="project-delete-button confirm" disabled={!canSubmit}>{action}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
