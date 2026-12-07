import { Box, Play, RotateCw, Square, Wrench } from 'lucide-react'
import { canChangeContainer, useContainerActions } from '../../composables/Project/useContainerActions'
import type { Environment, Project } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

const stateLabels: Record<string, string> = {
  running: 'Запущен',
  created: 'Создан',
  exited: 'Остановлен',
  paused: 'Приостановлен',
  restarting: 'Перезапускается',
  removing: 'Удаляется',
  dead: 'Завершён с ошибкой',
}

const actionLabels = {
  start: { title: 'Запуск контейнеров', working: 'Запускается', done: 'Запущен' },
  stop: { title: 'Остановка контейнеров', working: 'Останавливается', done: 'Остановлен' },
  rebuild: { title: 'Пересборка контейнеров', working: 'Пересобирается', done: 'Пересоздан' },
}

export function ProjectContainers({ environment, project }: { environment: Environment; project: Project }) {
  const { containers, listError, busy, refreshing, selected, batch, toggle, toggleAll, execute, refresh } = useContainerActions(environment, project.name)
  const startable = containers?.filter(item => canChangeContainer('start', item)) ?? []
  const stoppable = containers?.filter(item => canChangeContainer('stop', item)) ?? []
  const rebuildable = containers?.some(item => selected.has(item.id) && canChangeContainer('rebuild', item))
  const finishedRows = batch?.rows.filter(row => row.stage === 'done' || row.stage === 'skipped' || row.stage === 'failed').length ?? 0
  const memory = new Map(project.services.map(service => [service.name, service.memoryBytes]))
  const progressLabels = {
    queued: 'В очереди',
    working: batch && actionLabels[batch.action].working,
    verifying: 'Проверяем состояние',
    done: batch && actionLabels[batch.action].done,
    skipped: 'Пропущен',
    failed: 'Ошибка',
  }

  return (
    <section className="project-info-card">
      <div className="container-toolbar">
        <h2><Box size={18} /> Контейнеры</h2>
        <button type="button" className="refresh-button" disabled={busy || refreshing} onClick={() => void refresh()}>
          <RotateCw size={15} /> Обновить список
        </button>
      </div>
      {listError && <p className="dash-alert" role="alert">{listError}</p>}
      {containers === null && !listError && <p className="dash-muted" role="status">Загружаем контейнеры проекта…</p>}
      {containers?.length === 0 && <p className="dash-muted">Контейнеры проекта не найдены.</p>}
      {!!containers?.length && (
        <>
          {project.managedDeployment
            ? <p className="dash-muted">Контейнеры продакшена управляются через развёртывание.</p>
            : <div className="container-toolbar container-actions">
              <label><input type="checkbox" checked={selected.size === containers.length} disabled={busy} onChange={toggleAll} /> Выбрать все</label>
              <div className="container-action-group">
                <button type="button" className="refresh-button" disabled={busy || !startable.some(item => selected.has(item.id))} onClick={() => void execute('start', 'selected')}><Play size={14} /> Запустить выбранные</button>
                <button type="button" className="refresh-button" disabled={busy || !stoppable.some(item => selected.has(item.id))} onClick={() => void execute('stop', 'selected')}><Square size={14} /> Остановить выбранные</button>
                <button type="button" className="refresh-button" disabled={busy || !rebuildable}
                  title="Пересобрать образы Compose и пересоздать выбранные сервисы. Для статических проектов контейнер пересоздаётся и загружает сохранённый index.html."
                  onClick={() => void execute('rebuild', 'selected')}><Wrench size={14} /> Пересобрать выбранные</button>
              </div>
              <div className="container-action-group">
                <button type="button" className="refresh-button" disabled={busy || !startable.length} onClick={() => void execute('start', 'all')}><Play size={14} /> Запустить все</button>
                <button type="button" className="refresh-button" disabled={busy || !stoppable.length} onClick={() => void execute('stop', 'all')}><Square size={14} /> Остановить все</button>
              </div>
            </div>}
          <ul className="project-info-list container-list">
            {containers.map(item => {
              const details = <span><strong>{item.name}</strong><code>{item.image}</code></span>
              return (
                <li key={item.id}>
                  {project.managedDeployment ? <div>{details}</div> : <label>
                    <input type="checkbox" checked={selected.has(item.id)} disabled={busy} onChange={() => toggle(item.id)} />
                    {details}
                  </label>}
                  <span>{stateLabels[item.state] ?? item.state}{item.state === 'running' && memory.get(item.name) != null && <> · {bytes(memory.get(item.name) ?? null)}</>}</span>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {batch && (
        <section className="container-progress" aria-label="Прогресс операции">
          <h3>{actionLabels[batch.action].title}</h3>
          <div role="status">
            {batch.phase === 'connecting' && <p>Подключаемся к серверу…</p>}
            {batch.phase === 'discovering' && <p>Проверяем контейнеры проекта…</p>}
            {batch.phase === 'processing' && <p>Обработано {finishedRows} из {batch.rows.length}</p>}
            {batch.phase === 'checkingPublication' && <p>Обновляем маршрут Caddy и проверяем адрес сайта…</p>}
            {batch.summary && (
              <p>{batch.rows.length
                ? `Готово: ${batch.summary.done}, пропущено: ${batch.summary.skipped}, ошибок: ${batch.summary.failed}.`
                : 'Контейнеров для этой операции нет.'}{busy && ' Обновляем список…'}</p>
            )}
          </div>
          {batch.error && <p className="dash-alert" role="alert">{batch.error}</p>}
          {!!batch.rows.length && (
            <>
              <progress max={batch.rows.length} value={finishedRows} aria-label="Обработано контейнеров" />
              <ul className="project-info-list container-progress-rows">
                {batch.rows.map(row => (
                  <li key={row.id}><strong>{row.name}</strong><span>{progressLabels[row.stage]}{row.error && `. ${row.error}`}</span></li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </section>
  )
}
