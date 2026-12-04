import { useSuspenseQuery } from '@tanstack/react-query'
import { ProjectPortsPanel } from '../components/Ports/ProjectPortsPanel'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { dashboardQuery } from '../queries/dashboard'
import { projectNavigation } from '../utils/shared/projectNavigation'

export function PortsPage() {
  const { data: { inventory, user } } = useSuspenseQuery(dashboardQuery)
  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={user.email} projects={projectNavigation(inventory.hosts)} />
      <main className="dash-main">
        <div className="dash-content">
          <header className="page-heading"><h1>Используемые порты</h1></header>
          <ProjectPortsPanel hosts={inventory.hosts} certificates={inventory.certificates} />
        </div>
      </main>
    </div>
  )
}
