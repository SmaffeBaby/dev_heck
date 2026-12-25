import { Link } from '@tanstack/react-router'
import { Archive, ArrowLeft, CircleAlert, FolderOpen, Server, LoaderCircle, RefreshCw, Terminal } from 'lucide-react'
import { DashboardOverviewLoading, MachineHistoryLoading } from '../components/Dashboard/DashboardLoading'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { ProjectsTable } from '../components/Dashboard/ProjectsTable'
import { StorageBreakdown, BackupList } from '../components/Dashboard/StorageBreakdown'
import { VirtualMachineCard } from '../components/Dashboard/VirtualMachineCard'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { useDashboardPage } from '../composables/Dashboard/useDashboardPage'
import { serverNavigation } from '../utils/shared/serverNavigation'
import type { Environment } from '../types/shared/inventory'

const MachineHistoryCharts = lazy(() => import('../components/Dashboard/MachineHistoryCharts'))
const time = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', second: '2-digit' })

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
    inventory, email, updating, removed, server, tab, selection, query, setQuery, sort, setSort,
    refreshing, failedRefresh, active, certificates, capacity, hasDiskData, online, count,
    groups, visibleCount, refresh,
  } = useDashboardPage()

  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={email} servers={serverNavigation(inventory)} />

      <main className="dash-main">
        <div className="dash-content">
          {server && (
            <Link to="/" search={{ tab }} className="project-back">
              <ArrowLeft size={16} aria-hidden="true" /> Назад
            </Link>
          )}
          <header className="page-heading">
            <div>
              <h1>{selection === 'all' ? 'Обзор сервера' : active[0]?.label}</h1>
              {selection !== 'all' && <p>{active[0]?.hostname}</p>}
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

          <nav className="project-tabs dashboard-tabs" aria-label="Разделы сервера">
            <Link to="/" search={{ server }} activeOptions={{ exact: true }} resetScroll={false}>
              <Server size={17} aria-hidden="true" /> О сервере
            </Link>
            <Link to="/" search={{ server, tab: 'projects', removed }} activeOptions={{ exact: true }} resetScroll={false}>
              <FolderOpen size={17} aria-hidden="true" /> Проекты <span>{online ? count : '—'}</span>
            </Link>
            <Link to="/" search={{ server, tab: 'backups' }} activeOptions={{ exact: true }} resetScroll={false}>
              <Archive size={17} aria-hidden="true" /> Резервные копии
            </Link>
          </nav>

          {tab === 'projects' ? (
            <>
              {removed && <p id="project-removed" className="dash-notice" role="status">Проект <strong>{removed}</strong> перемещён в <Link to="/trash">корзину</Link>.</p>}
              <ProjectsTable groups={groups} certificates={certificates} canCreate={selection !== 'crm'} visibleCount={visibleCount} query={query} onQueryChange={setQuery} sort={sort} onSortChange={setSort} />
            </>
          ) : tab === 'backups' ? (
            <BackupList hosts={active} />
          ) : (
            <>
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
              <NearViewport placeholder={<section className="dash-section"><h2>Что занимает место</h2></section>}>
                <StorageBreakdown hosts={active} usedBytes={hasDiskData ? capacity.usedBytes : null} />
              </NearViewport>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
