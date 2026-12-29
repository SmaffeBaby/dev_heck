import { GlassLayer } from '../liquid-glass/glass-layer'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'
import { toast } from '../liquid-glass/glass-toast'
import { GlassButton } from '../liquid-glass/glass-button'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Columns3, Copy, Play, RotateCw, Search, Square, Terminal, Wrench, X } from 'lucide-react'
import { Fragment, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { canChangeContainer, type useContainerActions } from '../../composables/Project/useContainerActions'
import type { ProjectContainer } from '../../types/shared/containerActions'
import type { Project } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'
import { DockerIcon } from '../shared/DockerIcon'
import { ContainerCommandsDialog } from './ContainerCommandsDialog'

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

const columnLabels = {
  id: 'ID контейнера',
  image: 'Образ',
  ports: 'Порты',
  cpu: 'CPU',
  memory: 'RAM',
  started: 'Последний запуск',
}

type Column = keyof typeof columnLabels
const allColumns = Object.keys(columnLabels) as Column[]
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' })
const cpuFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

function portsFor(container: ProjectContainer, fallback?: Project['services'][number]['ports']) {
  return [...new Set(Object.entries(container.ports ?? fallback ?? {}).flatMap(([socket, bindings]) => {
    const [port, protocol] = socket.split('/')
    return bindings?.map(binding => `${binding.HostPort}:${port}${protocol && protocol !== 'tcp' ? '/' + protocol : ''}`) ?? []
  }))]
}

export function ProjectContainers({ actions, project }: { actions: ReturnType<typeof useContainerActions>; project: Project }) {
  const { containers, listError, busy, refreshing, selected, batch, toggle, toggleAll, execute, refresh } = actions
  const [search, setSearch] = useState('')
  const [runningOnly, setRunningOnly] = useState(false)
  const [ascending, setAscending] = useState(true)
  const [hiddenColumns, setHiddenColumns] = useState<Set<Column>>(new Set())
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const commandDialog = useRef<HTMLDialogElement>(null)
  const [commandTargets, setCommandTargets] = useState<ProjectContainer[]>([])

  function showCommands(targets: ProjectContainer[]) {
    setCommandTargets(targets)
    commandDialog.current?.showModal()
  }
  const readOnly = Boolean(project.managedDeployment)
  const services = new Map(project.services.map(service => [service.name, service]))
  const query = search.trim().toLowerCase()
  const rows = (containers ?? []).map(container => ({
    ...container,
    displayedPorts: portsFor(container, services.get(container.name)?.ports),
    memory: services.get(container.name)?.memoryBytes ?? null,
  }))
  const shown = rows
    .filter(row => (!runningOnly || row.state === 'running') &&
      [row.name, row.image, row.id, row.composeProject ?? '', ...row.displayedPorts].some(value => value.toLowerCase().includes(query)))
    .sort((a, b) => a.name.localeCompare(b.name) * (ascending ? 1 : -1))
  const groups = new Map<string | null, typeof shown>()
  for (const row of shown) {
    const group = row.composeProject ?? null
    const list = groups.get(group)
    if (list) list.push(row)
    else groups.set(group, [row])
  }
  const visibleIds = shown.filter(row => query || !row.composeProject || !collapsedGroups.has(row.composeProject)).map(row => row.id)
  const checkedVisible = visibleIds.filter(id => selected.has(id)).length
  const selectedRows = rows.filter(row => selected.has(row.id))
  const runningRows = rows.filter(row => row.state === 'running')
  const sampledCpu = runningRows.flatMap(row => row.cpuPercent == null ? [] : [row.cpuPercent])
  const sampledMemory = runningRows.flatMap(row => row.memory == null ? [] : [row.memory])
  const columns = allColumns.filter(column => !hiddenColumns.has(column))
  const colSpan = columns.length + (readOnly ? 1 : 3)
  const finishedRows = batch?.rows.filter(row => row.stage === 'done' || row.stage === 'skipped' || row.stage === 'failed').length ?? 0
  const progressLabels = {
    queued: 'В очереди',
    working: batch && actionLabels[batch.action].working,
    verifying: 'Проверяем состояние',
    done: batch && actionLabels[batch.action].done,
    skipped: 'Пропущен',
    failed: 'Ошибка',
  }

  async function copyId(id: string) {
    try {
      await navigator.clipboard.writeText(id)
      toast.success(`Скопирован ID ${id.slice(0, 12)}.`)
    } catch {
      toast.error('Не удалось скопировать ID.')
    }
  }

  function renderRow(row: typeof shown[number], grouped: boolean) {
    const primary = canChangeContainer('stop', row) ? 'stop' : 'start'
    const primaryLabel = primary === 'stop' ? 'Остановить' : 'Запустить'
    const state = stateLabels[row.state] ?? row.state
    const started = row.startedAt && !row.startedAt.startsWith('0001-') ? new Date(row.startedAt) : null
    const validStarted = started && Number.isFinite(started.getTime())
    const values: Record<Column, ReactNode> = {
      id: <button type="button" className="container-id" title={row.id} aria-label={`Скопировать ID ${row.name}`} onClick={() => void copyId(row.id)}>
        <code>{row.id.slice(0, 12)}</code><Copy size={13} aria-hidden="true" />
      </button>,
      image: <code className="container-image" title={row.image}>{row.image}</code>,
      ports: row.displayedPorts.length ? <span className="container-port-list">{row.displayedPorts.map(port => <code key={port}>{port}</code>)}</span> : '—',
      cpu: row.state === 'running' && row.cpuPercent != null ? `${cpuFormat.format(row.cpuPercent)}%` : '—',
      memory: row.state === 'running' ? bytes(row.memory) : '—',
      started: validStarted ? <time dateTime={row.startedAt ?? undefined} title="Московское время">{dateFormat.format(started)} МСК</time> : '—',
    }
    return (
      <tr key={row.id} data-selected={selected.has(row.id)}>
        {!readOnly && <td className="container-select-cell"><input type="checkbox" checked={selected.has(row.id)} disabled={busy}
          aria-label={`Выбрать ${row.name}`} onChange={() => toggle(row.id)} /></td>}
        <th scope="row" className="container-name-cell">
          <div className="container-row-name" data-grouped={grouped}>
            <span className="container-state-dot" data-state={row.state} aria-hidden="true" />
            <span><strong>{row.name}</strong><small>{state}</small></span>
          </div>
        </th>
        {columns.map(column => <td key={column} data-column={column}>{values[column]}</td>)}
        {!readOnly && <td className="container-row-actions">
          <button type="button" className="container-icon-button" aria-label={`${primaryLabel} ${row.name}`} title={primaryLabel}
            disabled={busy || !canChangeContainer(primary, row)} onClick={() => void execute(primary, 'selected', new Set([row.id]))}>
            {primary === 'stop' ? <Square size={15} /> : <Play size={16} />}
          </button>
          {row.rebuildable && <button type="button" className="container-icon-button" aria-label={`Пересобрать ${row.name}`} title="Пересобрать"
            disabled={busy || !canChangeContainer('rebuild', row)} onClick={() => void execute('rebuild', 'selected', new Set([row.id]))}>
            <Wrench size={15} />
          </button>}
          {row.commands && <button type="button" className="container-icon-button" aria-label={`Команды Docker для ${row.name}`} title="Команды Docker"
            onClick={() => showCommands([row])}><Terminal size={15} /></button>}
        </td>}
      </tr>
    )
  }

  return (
    <section className="project-info-card container-panel" aria-label="Контейнеры проекта">
      <div className="container-toolbar container-header">
        <h2><DockerIcon size={20} /> Контейнеры</h2>
        <GlassButton size="sm" pull={false} type="button" className="refresh-button" disabled={busy || refreshing} onClick={() => void refresh()}>
          <RotateCw size={15} className={refreshing ? 'spin' : undefined} /> Обновить список
        </GlassButton>
      </div>
      {listError && <p className="dash-alert" role="alert">{listError}</p>}
      {containers === null && !listError && <p className="dash-muted" role="status">Загружаем контейнеры проекта…</p>}
      {containers?.length === 0 && <p className="dash-muted">Контейнеры проекта не найдены.</p>}
      {!!containers?.length && (
        <>
          <dl className="container-summary">
            <div><dt>Запущено</dt><dd>{runningRows.length} <small>из {rows.length}</small></dd></div>
            <div><dt>CPU контейнеров</dt><dd>{sampledCpu.length ? `${sampledCpu.length < runningRows.length ? '≥ ' : ''}${cpuFormat.format(sampledCpu.reduce((sum, value) => sum + value, 0))}%` : '—'}</dd></div>
            <div><dt>RAM контейнеров</dt><dd>{sampledMemory.length ? `${sampledMemory.length < runningRows.length ? '≥ ' : ''}${bytes(sampledMemory.reduce((sum, value) => sum + value, 0))}` : '—'}</dd></div>
          </dl>
          <div className="container-toolbar container-filters">
            <div className="container-search" data-glass-host="">
              <GlassLayer surface="frosted" swell={false} />
              <Search size={16} aria-hidden="true" />
              <input aria-label="Поиск контейнеров" placeholder="Поиск по имени, образу или порту" value={search} onChange={event => setSearch(event.target.value)} />
              {search && <button type="button" className="container-icon-button" aria-label="Очистить поиск" onClick={() => setSearch('')}><X size={15} /></button>}
            </div>
            <div className="container-running-filter">
              <GlassSwitch size="sm" label="Только запущенные" checked={runningOnly} onChange={setRunningOnly} />
            </div>
            <details className="container-column-picker">
              <summary><Columns3 size={16} /> Столбцы</summary>
              <div>{allColumns.map(column => (
                <label key={column}><input type="checkbox" checked={!hiddenColumns.has(column)} onChange={() => setHiddenColumns(previous => {
                  const next = new Set(previous)
                  if (!next.delete(column)) next.add(column)
                  return next
                })} /> {columnLabels[column]}</label>
              ))}</div>
            </details>
          </div>
          {readOnly ? <p className="container-readonly dash-muted">Контейнеры продакшена управляются через развёртывание.</p> : (
            <div className="container-toolbar container-bulk">
              <div className="container-action-group" aria-label="Действия с выбранными">
                <span>Выбрано: {selectedRows.length}</span>
                <GlassButton size="sm" pull={false} type="button" className="container-command" disabled={busy || !selectedRows.some(row => canChangeContainer('start', row))} onClick={() => void execute('start', 'selected')}><Play size={14} /> Запустить</GlassButton>
                <GlassButton size="sm" pull={false} type="button" className="container-command" disabled={busy || !selectedRows.some(row => canChangeContainer('stop', row))} onClick={() => void execute('stop', 'selected')}><Square size={14} /> Остановить</GlassButton>
                <GlassButton size="sm" pull={false} type="button" className="container-command" disabled={busy || !selectedRows.some(row => canChangeContainer('rebuild', row))} onClick={() => void execute('rebuild', 'selected')}><Wrench size={14} /> Пересобрать</GlassButton>
                <GlassButton size="sm" pull={false} type="button" className="container-command" disabled={!selectedRows.some(row => row.commands)}
                  onClick={() => showCommands(selectedRows)}><Terminal size={14} /> Команды</GlassButton>
              </div>
              <div className="container-action-group" aria-label="Действия со всеми контейнерами">
                <GlassButton size="sm" pull={false} type="button" className="container-command" disabled={busy || !rows.some(row => canChangeContainer('start', row))} onClick={() => void execute('start', 'all')}>Запустить все</GlassButton>
                <GlassButton size="sm" pull={false} type="button" className="container-command" disabled={busy || !rows.some(row => canChangeContainer('stop', row))} onClick={() => void execute('stop', 'all')}>Остановить все</GlassButton>
              </div>
            </div>
          )}
          <div className="container-table-scroll" role="region" aria-label="Список контейнеров" tabIndex={0}>
            <table className="container-table" aria-label="Контейнеры">
              <thead><tr>
                {!readOnly && <th className="container-select-cell" scope="col"><input type="checkbox" aria-label="Выбрать видимые контейнеры"
                  ref={element => { if (element) element.indeterminate = checkedVisible > 0 && checkedVisible < visibleIds.length }}
                  checked={visibleIds.length > 0 && checkedVisible === visibleIds.length} disabled={busy || !visibleIds.length}
                  onChange={() => toggleAll(visibleIds)} /></th>}
                <th scope="col" aria-sort={ascending ? 'ascending' : 'descending'}><button type="button" className="container-sort" onClick={() => setAscending(value => !value)}>
                  Имя {ascending ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
                </button></th>
                {columns.map(column => <th key={column} scope="col" data-column={column}>{columnLabels[column]}</th>)}
                {!readOnly && <th scope="col">Действия</th>}
              </tr></thead>
              <tbody>
                {Array.from(groups, ([group, items]) => {
                  if (!group) return items.map(row => renderRow(row, false))
                  const expanded = Boolean(query) || !collapsedGroups.has(group)
                  const groupIds = items.map(row => row.id)
                  const checkedGroup = groupIds.filter(id => selected.has(id)).length
                  return (
                    <Fragment key={group}>
                      <tr className="container-compose-row">
                        {!readOnly && <td className="container-select-cell"><input type="checkbox" aria-label={`Выбрать группу ${group}`}
                          ref={element => { if (element) element.indeterminate = checkedGroup > 0 && checkedGroup < groupIds.length }}
                          checked={checkedGroup === groupIds.length} disabled={busy} onChange={() => toggleAll(groupIds)} /></td>}
                        <td colSpan={readOnly ? colSpan : colSpan - 1}>
                        <button type="button" aria-expanded={expanded} disabled={Boolean(query)} onClick={() => setCollapsedGroups(previous => {
                          const next = new Set(previous)
                          if (!next.delete(group)) next.add(group)
                          return next
                        })}>{expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          <strong>{group}</strong><span>Compose · {items.filter(row => row.state === 'running').length} из {items.length} запущено</span>
                        </button>
                        </td>
                      </tr>
                      {expanded && items.map(row => renderRow(row, true))}
                    </Fragment>
                  )
                })}
                {!shown.length && <tr><td className="container-empty" colSpan={colSpan}>По заданным фильтрам контейнеры не найдены.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
      {!readOnly && <ContainerCommandsDialog dialog={commandDialog} targets={commandTargets} />}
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
