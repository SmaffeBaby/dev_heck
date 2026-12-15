import { Link } from '@tanstack/react-router'
import { Activity, CircleAlert, Database, FolderOpen, HardDrive, LoaderCircle, RefreshCw, Terminal } from 'lucide-react'
import { CapacityBar } from '../components/Dashboard/CapacityBar'
import { DashboardOverviewLoading, MachineHistoryLoading } from '../components/Dashboard/DashboardLoading'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { ProjectsTable } from '../components/Dashboard/ProjectsTable'
import { StorageBreakdown } from '../components/Dashboard/StorageBreakdown'
import { VirtualMachineCard } from '../components/Dashboard/VirtualMachineCard'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { useDashboardPage } from '../composables/Dashboard/useDashboardPage'
import { bytes } from '../utils/shared/formatBytes'
import { serverNavigation } from '../utils/shared/serverNavigation'
import type { Environment } from '../types/shared/inventory'

const MachineHistoryCharts = lazy(() => import('../components/Dashboard/MachineHistoryCharts'))
const time = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', second: '2-digit' })

function percent(part: number, total: number) {
  return total ? Math.min(100, Math.round(100 * part / total)) : 0
}

function NearViewport({ children, placeholder }: { children: ReactNode; placeholder: ReactNode }) {
  const target = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const element = target.current
    if (!element) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      setVisible(true)
      observer.disconnect()
    }, { rootMargin: '200px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return <div ref={target}>{visible ? children : placeholder}</div>
}

export function DashboardPending({ email, server }: { email: string | null; server?: Environment }) {
  const title = server === 'dev' ? 'Dev-projects' : server === 'crm' ? 'CRM' : 'Обзор сервера'
  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={email} />
      <main className="dash-main">
        <div className="dash-content">
          <header className="page-heading"><h1>{title}</h1></header>
          <DashboardOverviewLoading />
        </div>
      </main>
    </div>
  )
}

export function DashboardPage() {
  const {
    inventory, email, updating, removed, selection, query, setQuery, sort, setSort,
    refreshing, failedRefresh, active, certificates, capacity, hasDiskData, online, count,
    groups, visibleCount, refresh,
  } = useDashboardPage()

  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={email} servers={serverNavigation(inventory)} />

      <main className="dash-main">
        <div className="dash-content">
          <header className="page-heading">
            <div>
              <h1>{selection === 'all' ? 'Обзор сервера' : active[0]?.label}</h1>
              <p>{selection === 'all' ? 'Диски, память и проекты виртуальных машин' : active[0]?.hostname}</p>
            </div>
            <div className="page-actions">
              <span className={`update-time${updating && !refreshing ? ' update-time-busy' : ''}`} role="status">
                {refreshing ? 'Обновляем сводку' : updating ? (
                  <><LoaderCircle size={14} className="spin" aria-hidden="true" /> Обновляем данные ВМ и проектов</>
                ) : `Обновлено в ${time.format(new Date(inventory.updatedAt))}`}
              </span>
              <button type="button" className="refresh-button" onClick={refresh} disabled={refreshing}>
                <RefreshCw size={16} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
                {refreshing ? 'Обновляем…' : 'Обновить'}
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
            <NearViewport placeholder={<div className="machine-charts-placeholder" aria-hidden="true" />}>
              <Suspense fallback={<MachineHistoryLoading />}><MachineHistoryCharts hosts={active} /></Suspense>
            </NearViewport>
          </section>

          {removed && <p id="project-removed" className="dash-notice" role="status">Проект <strong>{removed}</strong> перемещён в <Link to="/trash">корзину</Link>.</p>}
          <ProjectsTable groups={groups} certificates={certificates} canCreate={selection !== 'crm'} visibleCount={visibleCount} query={query} onQueryChange={setQuery} sort={sort} onSortChange={setSort} />
          <NearViewport placeholder={<section className="dash-section"><h2>Что занимает место</h2></section>}>
            <StorageBreakdown hosts={active} usedBytes={hasDiskData ? capacity.usedBytes : null} />
          </NearViewport>
        </div>
      </main>
    </div>
  )
}
