import { Activity, CircleAlert, Database, Folder, FolderOpen, HardDrive, LayoutGrid, RefreshCw, ShieldCheck } from 'lucide-react'
import { CapacityBar } from '../components/Dashboard/CapacityBar'
import { CertificatesPanel } from '../components/Dashboard/CertificatesPanel'
import { ProjectPortsPanel } from '../components/Dashboard/ProjectPortsPanel'
import { ProjectsTable } from '../components/Dashboard/ProjectsTable'
import { VirtualMachineCard } from '../components/Dashboard/VirtualMachineCard'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { useDashboardPage } from '../composables/Dashboard/useDashboardPage'
import { bytes } from '../utils/shared/formatBytes'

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
      <DashboardSidebar email={email}>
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
            <h2 id="machines-title">Виртуальные машины</h2>
            <div className="machine-grid">{active.map(host => <VirtualMachineCard key={host.id} host={host} />)}</div>
          </section>

          {removed && <p id="project-removed" className="dash-notice" role="status">Проект <strong>{removed}</strong> перемещён в <code>~/dev-projects/.trash</code>.</p>}
          <ProjectsTable groups={groups} certificates={certificates} canCreate={selection !== 'crm'} visibleCount={visibleCount} query={query} onQueryChange={setQuery} sort={sort} onSortChange={setSort} />
          <ProjectPortsPanel hosts={active} certificates={certificates} />
          <CertificatesPanel endpoints={certificates} checkedAt={inventory.updatedAt} />
        </div>
      </main>
    </div>
  )
}
