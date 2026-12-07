import { Link } from '@tanstack/react-router'
import { Activity, CircleAlert, Database, Folder, FolderOpen, HardDrive, RefreshCw, Terminal } from 'lucide-react'
import { CapacityBar } from '../components/Dashboard/CapacityBar'
import { lazy, Suspense } from 'react'
import { ProjectsTable } from '../components/Dashboard/ProjectsTable'
import { StorageBreakdown } from '../components/Dashboard/StorageBreakdown'
import { VirtualMachineCard } from '../components/Dashboard/VirtualMachineCard'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { useDashboardPage } from '../composables/Dashboard/useDashboardPage'
import { bytes } from '../utils/shared/formatBytes'
import { projectNavigation } from '../utils/shared/projectNavigation'

const MachineHistoryCharts = lazy(() => import('../components/Dashboard/MachineHistoryCharts'))
const time = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', second: '2-digit' })

function percent(part: number, total: number) {
  return total ? Math.min(100, Math.round(100 * part / total)) : 0
}

export function DashboardPage() {
  const {
    inventory, email, removed, selection, setSelection, query, setQuery, sort, setSort,
    refreshing, failedRefresh, active, certificates, capacity, hasDiskData, online, count,
    groups, visibleCount, refresh,
  } = useDashboardPage()

  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={email} projects={projectNavigation(inventory.hosts)} overviewActive={selection === 'all'} onOverview={() => setSelection('all')}>
        {inventory.hosts.map(host => (
          <button type="button" key={host.id} aria-pressed={selection === host.id} onClick={() => setSelection(host.id)}>
            <Folder size={18} /><span>{host.label}</span><small>{host.available ? host.projects.length : '—'}</small>
          </button>
        ))}
      </DashboardSidebar>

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
            {selection !== 'all' && (
              <div className="machine-actions">
                <Link to="/console/$environment" params={{ environment: selection }} className="refresh-button">
                  <Terminal size={16} aria-hidden="true" /> Консоль
                </Link>
              </div>
            )}
            <h2 id="machines-title">Виртуальные машины</h2>
            <div className="machine-grid">{active.map(host => <VirtualMachineCard key={host.id} host={host} />)}</div>
            <Suspense fallback={<p className="machine-message" role="status">Загружаем графики…</p>}>
              <MachineHistoryCharts hosts={active} />
            </Suspense>
          </section>

          {removed && <p id="project-removed" className="dash-notice" role="status">Проект <strong>{removed}</strong> перемещён в <Link to="/trash">корзину</Link>.</p>}
          <ProjectsTable groups={groups} certificates={certificates} canCreate={selection !== 'crm'} visibleCount={visibleCount} query={query} onQueryChange={setQuery} sort={sort} onSortChange={setSort} />
          <StorageBreakdown hosts={active} usedBytes={hasDiskData ? capacity.usedBytes : null} />
        </div>
      </main>
    </div>
  )
}
