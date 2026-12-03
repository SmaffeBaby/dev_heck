import { getRouteApi } from '@tanstack/react-router'
import { ProjectPortsPanel } from '../components/Ports/ProjectPortsPanel'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { projectNavigation } from '../utils/shared/projectNavigation'

const route = getRouteApi('/ports')

export function PortsPage() {
  const { inventory, user } = route.useLoaderData()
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
