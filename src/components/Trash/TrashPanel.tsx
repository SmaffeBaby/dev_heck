import { GlassDialog } from '../shared/GlassDialog'
import { GlassButton } from '../liquid-glass/glass-button'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { RotateCcw, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTrashDialog } from '../../composables/Trash/useTrashDialog'
import { dashboardQuery } from '../../queries/dashboard'
import { parsePublicationPort } from '../../utils/Project/publication'
import { getWindowsPortRemovalCommands, parseTrashResult, trashMessages, type TrashEntry, type TrashResult } from '../../utils/Trash/trash'

const time = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'medium', timeStyle: 'short' })
const trashUrl = '/trash'

export function TrashPanel({ entries, result }: { entries: TrashEntry[] | null; result?: TrashResult }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [cleanup, setCleanup] = useState(false)
  const [pending, setPending] = useState(false)
  const [outcome, setOutcome] = useState<{ result: TrashResult; releasedPorts: number[] }>()
  const { dialog, entry, input, setInput, open, close, expected, selected, canSubmit } = useTrashDialog(entries ?? [])
  const action = entry ? 'Удалить окончательно' : 'Очистить корзину'
  const message = outcome?.result ?? result
  const success = message === 'deleted' || message === 'emptied' || message === 'restored'
  const withPorts = selected.filter((project): project is TrashEntry & { publicationPort: number } => project.publicationPort !== undefined)

  function openDialog(project: TrashEntry | null) {
    setCleanup(false)
    open(project)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    if (!cleanup || !withPorts.length) return
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const body = new FormData(form)
    setPending(true)
    try {
      const response = await fetch(trashUrl, { method: 'POST', headers: { Accept: 'application/json' }, body })
      if (response.redirected) {
        window.location.assign(response.url)
        return
      }
      const data = await response.json()
      const releasedPorts = Array.isArray(data.releasedPorts)
        ? data.releasedPorts.filter((port: unknown): port is number => typeof port === 'number' && parsePublicationPort(String(port)) !== null && port !== 8443)
        : []
      setOutcome({ result: parseTrashResult(data).result ?? 'unavailable', releasedPorts })
      close()
      void queryClient.invalidateQueries({ queryKey: dashboardQuery.queryKey })
      void router.invalidate()
    } catch {
      setOutcome({ result: 'unavailable', releasedPorts: [] })
      close()
      void queryClient.invalidateQueries({ queryKey: dashboardQuery.queryKey })
      void router.invalidate()
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      {message && <p className={success ? 'dash-notice' : 'dash-alert'} role={success ? 'status' : 'alert'}>{trashMessages[message]}</p>}
      {!!outcome?.releasedPorts.length && (
        <section className="project-info-card publication-guide">
          <h2>Снимите проброс портов на Windows Server</h2>
          <p>Маршруты в Caddy сняты. Выполните эти команды в PowerShell от имени администратора на сервере <code>192.168.10.250</code>.</p>
          <pre><code>{outcome.releasedPorts.map(getWindowsPortRemovalCommands).join('\n\n')}</code></pre>
        </section>
      )}
      <section className="project-info-card trash-panel" aria-labelledby="trash-list-title">
        <div className="trash-toolbar">
          <h2 id="trash-list-title">Удалённые проекты</h2>
          {entries && entries.length > 0 && <GlassButton size="sm" pull={false} className="project-delete-button" type="button" onClick={() => openDialog(null)}><Trash2 size={16} /> Очистить корзину</GlassButton>}
        </div>
        {entries === null ? <p className="dash-muted">Не удалось прочитать корзину Dev-ВМ.</p> : entries.length ? (
          <ul className="project-info-list">
            {entries.map(project => (
              <li key={project.id}>
                <div><strong>{project.name}</strong><time dateTime={new Date(project.archivedAt * 1000).toISOString()}>{time.format(project.archivedAt * 1000)} МСК</time></div>
                <div className="trash-row-actions">
                  <form method="post" action={trashUrl}>
                    <input type="hidden" name="entry" value={project.id} />
                    <GlassButton size="sm" pull={false} className="refresh-button" type="submit" name="action" value="restore" aria-label={`Восстановить: ${project.name}`}><RotateCcw size={15} /> Восстановить</GlassButton>
                  </form>
                  <GlassButton size="sm" pull={false} className="project-delete-button" type="button" onClick={() => openDialog(project)} aria-label={`Удалить окончательно: ${project.name}`}><Trash2 size={15} /> Удалить</GlassButton>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="dash-muted">Корзина пуста.</p>}
      </section>
      <GlassDialog ref={dialog} className="project-delete-dialog" aria-labelledby="trash-dialog-title" aria-describedby="trash-dialog-description">
        <form method="post" action={trashUrl} onSubmit={submit}>
          <h2 id="trash-dialog-title">{action}</h2>
          <p id="trash-dialog-description">{entry ? <>Файлы проекта <strong>{entry.name}</strong> будут удалены без возможности восстановления.</> : <>Все показанные проекты ({selected.length}) будут удалены без возможности восстановления.</>}</p>
          <label htmlFor="trash-confirmation">Введите <strong>{expected}</strong></label>
          <input id="trash-confirmation" name="confirmation" value={input} onChange={event => setInput(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
          <input type="hidden" name="action" value={entry ? 'purge' : 'empty'} />
          {selected.map(project => <input key={project.id} type="hidden" name="entry" value={project.id} />)}
          {!!withPorts.length && (
            <label className="trash-release-ports">
              <input type="checkbox" name="releasePorts" value="yes" checked={cleanup} onChange={event => setCleanup(event.target.checked)} />
              <span>Очистить {withPorts.length === 1 ? 'порт' : 'порты'} {withPorts.map(project => project.publicationPort).join(', ')}</span>
            </label>
          )}
          {withPorts.map(project => <input key={project.id} type="hidden" name="release" value={`${project.name}:${project.publicationPort}`} />)}
          {cleanup && !!withPorts.length && <p>Сайт снимет маршруты в Caddy и покажет команды для Windows Server.</p>}
          <div className="project-delete-actions">
            <GlassButton size="sm" pull={false} type="button" className="refresh-button" onClick={close} disabled={pending}>Отмена</GlassButton>
            <GlassButton material="tinted" size="sm" type="submit" className="project-delete-button confirm" disabled={!canSubmit || pending}>{pending ? 'Удаление…' : action}</GlassButton>
          </div>
        </form>
      </GlassDialog>
    </>
  )
}
