import { useRouter } from '@tanstack/react-router'
import {
  Activity, Box, ChevronDown, ChevronRight, CircleAlert, Cpu, Database, Folder, FolderOpen,
  HardDrive, Layers3, LayoutGrid, LogOut, MemoryStick, RefreshCw, Search, Server, ShieldCheck, Terminal,
} from 'lucide-react'
import { Fragment, useState } from 'react'
import type { Disk, Environment, Host, Inventory, Project } from '../lib/inventory-types'
import { CertificatesPanel } from './CertificatesPanel'

type Selection = 'all' | Environment
type Sort = 'name' | 'diskBytes' | 'memoryBytes'

const byteUnits = ['Б', 'КиБ', 'МиБ', 'ГиБ', 'ТиБ']
const magnitude = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const time = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', second: '2-digit' })

function bytes(value: number | null) {
  if (value === null) return '—'
  if (value === 0) return '0 Б'
  const power = Math.min(Math.floor(Math.log(value) / Math.log(1024)), byteUnits.length - 1)
  return `${magnitude.format(value / 1024 ** power)} ${byteUnits[power]}`
}

function percent(part: number, total: number) {
  return total ? Math.min(100, Math.round(100 * part / total)) : 0
}

function CapacityBar({ used, total, label }: { used: number; total: number; label: string }) {
  const value = total ? Math.min(100, 100 * used / total) : 0
  return (
    <div className="capacity-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div className="capacity-fill" style={{ width: `${value}%` }} />
    </div>
  )
}

function Stack({ tags }: { tags: string[] }) {
  return tags.length ? (
    <div className="stack-tags">
      {tags.map(tag => <span className="stack-tag" key={tag}>{tag}</span>)}
    </div>
  ) : <span className="dash-muted">Не определён</span>
}

function Machine({ host }: { host: Host }) {
  const disk = host.disks.find(volume => volume.path === '/')

  return (
    <section className="machine-card">
      <div className="machine-header">
        <div className="machine-icon"><Server size={18} /></div>
        <div>
          <h3>{host.hostname}</h3>
          <p>{host.label}</p>
        </div>
        <span className={`connection ${host.available ? 'is-online' : ''}`}>
          <span />{host.available ? 'На связи' : 'Недоступна'}
        </span>
      </div>
      {disk && (
        <div className="machine-metric">
          <div className="machine-metric-label"><span><HardDrive size={14} /> Системный том <code>/</code></span><strong>{bytes(disk.freeBytes)} из {bytes(disk.totalBytes)} свободно</strong></div>
          <CapacityBar used={disk.usedBytes} total={disk.totalBytes} label={`Занято на системном томе ${host.hostname}`} />
        </div>
      )}
      {host.memory && (
        <div className="machine-metric-label machine-ram">
          <span><MemoryStick size={14} /> RAM ВМ</span>
          <strong>{bytes(host.memory.usedBytes)} <span className="dash-muted">/ {bytes(host.memory.totalBytes)}</span></strong>
        </div>
      )}
      {host.available && (
        <div className="machine-cpu">
          <div className="machine-metric-label">
            <span><Cpu size={14} /> Загрузка CPU</span>
            <strong>{host.cpuPercent === null ? '—' : `${magnitude.format(host.cpuPercent)}%`}</strong>
          </div>
          {host.cpuPercent !== null && <CapacityBar used={host.cpuPercent} total={100} label={`Загрузка CPU ${host.hostname}`} />}
        </div>
      )}
      {host.disks.length > 1 && (
        <details className="volume-details">
          <summary>Все тома <ChevronDown size={14} /></summary>
          {host.disks.map(volume => (
            <div className="volume-row" key={volume.path}>
              <code>{volume.path}</code><span>{bytes(volume.freeBytes)} из {bytes(volume.totalBytes)} свободно</span>
            </div>
          ))}
        </details>
      )}
      {!host.available && <p className="machine-message">Данные этой ВМ пока недоступны.</p>}
    </section>
  )
}

function ProjectDetails({ project }: { project: Project }) {
  return (
    <div className="project-details">
      <div>
        <h4><Layers3 size={15} /> Компоненты проекта</h4>
        {project.components.length ? project.components.map(component => (
          <div className="component-item" key={component.path}>
            <div><Folder size={15} /><strong>{component.name}</strong><span>{bytes(component.diskBytes)}</span></div>
            <Stack tags={component.stack} />
          </div>
        )) : <p className="dash-muted">Отдельные манифесты компонентов не найдены.</p>}
      </div>
      <div>
        <h4><Box size={15} /> Запущенные контейнеры</h4>
        {project.services.length ? project.services.map(service => (
          <div className="service-item" key={service.name}>
            <span title={`${service.name} · ${service.image}`}>{service.name}</span>
            <strong>{bytes(service.memoryBytes)}</strong>
          </div>
        )) : <p className="dash-muted">{project.memoryBytes === null ? 'Метрики контейнеров недоступны.' : 'Запущенные контейнеры не найдены.'}</p>}
      </div>
    </div>
  )
}

function totalDisk(disks: Disk[]) {
  return disks.reduce((total, disk) => ({
    totalBytes: total.totalBytes + disk.totalBytes,
    usedBytes: total.usedBytes + disk.usedBytes,
    freeBytes: total.freeBytes + disk.freeBytes,
  }), { totalBytes: 0, usedBytes: 0, freeBytes: 0 })
}

function matches(project: Project, query: string) {
  const names = [project.name, ...project.stack, ...project.components.flatMap(component => [component.name, ...component.stack])]
  return names.some(name => name.toLowerCase().includes(query))
}

function compareProjects(a: Project, b: Project, sort: Sort) {
  if (sort === 'name') return a.name.localeCompare(b.name)
  return (b[sort] ?? -1) - (a[sort] ?? -1) || a.name.localeCompare(b.name)
}

export function ServerDashboard({ inventory, email }: { inventory: Inventory; email: string | null }) {
  const router = useRouter()
  const [selection, setSelection] = useState<Selection>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('name')
  const [open, setOpen] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [failedRefresh, setFailedRefresh] = useState(false)
  const active = inventory.hosts.filter(host => selection === 'all' || host.id === selection)
  const certificates = inventory.certificates.filter(endpoint => selection === 'all' || endpoint.environment === selection)
  const capacity = totalDisk(active.flatMap(host => host.disks))
  const hasDiskData = capacity.totalBytes > 0
  const online = active.filter(host => host.available).length
  const count = active.reduce((sum, host) => sum + host.projects.length, 0)
  const normalizedQuery = query.trim().toLowerCase()
  const groups = active.map(host => ({
    host,
    projects: host.projects.filter(project => !normalizedQuery || matches(project, normalizedQuery))
      .sort((a, b) => compareProjects(a, b, sort)),
  }))
  const visibleCount = groups.reduce((sum, group) => sum + group.projects.length, 0)

  async function refresh() {
    setRefreshing(true)
    setFailedRefresh(false)
    try {
      await router.invalidate()
    } catch {
      setFailedRefresh(true)
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="dashboard-shell">
      <aside className="dash-sidebar">
        <div className="dash-brand"><div className="brand-mark"><Terminal size={20} /></div><strong>dev_check</strong></div>
        <nav className="dash-nav" aria-label="Виртуальные машины">
          <h2>Окружения</h2>
          <button type="button" aria-pressed={selection === 'all'} onClick={() => setSelection('all')}>
            <LayoutGrid size={18} /><span>Обзор</span>
          </button>
          {inventory.hosts.map(host => (
            <button type="button" key={host.id} aria-pressed={selection === host.id} onClick={() => setSelection(host.id)}>
              <Folder size={18} /><span>{host.label}</span><small>{host.available ? host.projects.length : '—'}</small>
            </button>
          ))}
          <a className="cert-nav-link" href="#certificates"><ShieldCheck size={18} /><span>Сертификаты</span></a>
        </nav>
        <div className="dash-account">
          <span className="account-avatar" aria-hidden="true">{(email ?? 'D').slice(0, 1).toUpperCase()}</span>
          <span className="account-name" title={email ?? undefined}>{email ?? 'Пользователь'}</span>
          <form action="/logout" method="post"><button type="submit" title="Выйти" aria-label="Выйти"><LogOut size={17} /></button></form>
        </div>
      </aside>

      <main className="dash-main">
        <div className="dash-content">
          <header className="page-heading">
            <div>
              <h1>{selection === 'all' ? 'Обзор сервера' : active[0]?.label}</h1>
              <p>{selection === 'all' ? 'Диски, память и проекты виртуальных машин' : active[0]?.hostname}</p>
            </div>
            <div className="page-actions">
              <span className="update-time" role="status">{refreshing ? 'Собираем метрики…' : `Обновлено в ${time.format(new Date(inventory.updatedAt))}`}</span>
              <button type="button" className="refresh-button" onClick={refresh} disabled={refreshing}>
                <RefreshCw size={16} className={refreshing ? 'spin' : undefined} /> Обновить
              </button>
            </div>
          </header>

          {(online < active.length || failedRefresh) && (
            <div className="dash-alert" role="status"><CircleAlert size={18} />
              {failedRefresh ? 'Не удалось обновить показатели.' : online ? 'Часть виртуальных машин недоступна. Сводка учитывает только полученные данные.' : 'Не удалось получить данные виртуальных машин.'}
            </div>
          )}

          <section aria-label="Сводка инфраструктуры" className="summary-grid">
            <div className="summary-card capacity-card">
              <div className="summary-label"><HardDrive size={18} /> Ёмкость томов ВМ</div>
              <div className="summary-number">{bytes(hasDiskData ? capacity.totalBytes : null)}</div>
              {hasDiskData && <CapacityBar used={capacity.usedBytes} total={capacity.totalBytes} label="Занято на доступных томах ВМ" />}
              {hasDiskData ? (
                <p className="capacity-caption">
                  <strong>Свободно {bytes(capacity.freeBytes)} из {bytes(capacity.totalBytes)}</strong>
                  <span>{bytes(capacity.usedBytes)} занято · {percent(capacity.usedBytes, capacity.totalBytes)}%</span>
                </p>
              ) : <p>Показатель недоступен</p>}
            </div>
            <div className="summary-card">
              <div className="summary-label"><Database size={18} /> Свободно на дисках</div>
              <div className="summary-number">{bytes(hasDiskData ? capacity.freeBytes : null)}</div>
              <p>{hasDiskData ? `На ${active.flatMap(host => host.disks).length} доступных томах` : 'Показатель недоступен'}</p>
            </div>
            <div className="summary-card">
              <div className="summary-label"><FolderOpen size={18} /> Проекты</div>
              <div className="summary-number">{online ? count : '—'}</div>
              <p><Activity size={13} /> {online} из {active.length} ВМ на связи</p>
            </div>
          </section>

          <section aria-labelledby="machines-title" className="dash-section">
            <h2 id="machines-title">Виртуальные машины</h2>
            <div className="machine-grid">{active.map(host => <Machine key={host.id} host={host} />)}</div>
          </section>

          <section aria-labelledby="projects-title" className="dash-section projects-panel">
            <div className="project-toolbar">
              <div className="project-title"><h2 id="projects-title">Проекты</h2><span>{visibleCount}</span></div>
              <div className="project-controls">
                <label className="project-search"><Search size={16} /><input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Поиск по проекту или стеку" placeholder="Поиск по проекту или стеку" /></label>
                <select aria-label="Сортировка проектов" value={sort} onChange={event => setSort(event.target.value as Sort)}>
                  <option value="name">По названию</option><option value="diskBytes">По размеру</option><option value="memoryBytes">По RAM</option>
                </select>
              </div>
            </div>
            <div className="project-table-wrap">
              <table className="project-table">
                <thead><tr><th scope="col">Проект</th><th scope="col" title="Место на диске, занятое каталогом проекта">Размер каталога</th><th scope="col" title="Суммарная RAM запущенных контейнеров проекта">RAM контейнеров</th><th scope="col">Стек</th></tr></thead>
                {groups.filter(group => group.projects.length > 0).map(({ host, projects }) => (
                  <tbody key={host.id}>
                    <tr className="project-group"><th scope="rowgroup" colSpan={4}><span><FolderOpen size={15} /> {host.label}</span></th></tr>
                    {projects.map(project => {
                      const expanded = open === project.path
                      return (
                        <Fragment key={project.path}>
                          <tr className={expanded ? 'project-row expanded' : 'project-row'}>
                            <th scope="row">
                              <button type="button" className="project-name" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : project.path)}>
                                {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                <span><strong>{project.name}</strong><small>{project.path}</small></span>
                              </button>
                            </th>
                            <td className="numeric" title={project.diskPartial ? 'Часть каталога недоступна для измерения' : undefined}>{project.diskPartial ? '≥ ' : ''}{bytes(project.diskBytes)}</td>
                            <td><span className="numeric" title={project.memoryPartial ? 'Получена память части контейнеров' : undefined}>{project.memoryPartial ? '≥ ' : ''}{bytes(project.memoryBytes)}</span>{project.services.length > 0 && <small className="service-count">Контейнеров: {project.services.length}</small>}</td>
                            <td><Stack tags={project.stack} /></td>
                          </tr>
                          {expanded && <tr className="detail-row"><td colSpan={4}><ProjectDetails project={project} /></td></tr>}
                        </Fragment>
                      )
                    })}
                  </tbody>
                ))}
                {!visibleCount && <tbody><tr><td className="no-projects" colSpan={4}>{normalizedQuery ? 'По этому запросу ничего не найдено.' : 'Нет доступных проектов.'}</td></tr></tbody>}
              </table>
            </div>
          </section>
          <CertificatesPanel endpoints={certificates} checkedAt={inventory.updatedAt} />
        </div>
      </main>
    </div>
  )
}
