import { useSuspenseQuery } from '@tanstack/react-query'
import { ProjectPortsPanel } from '../components/Ports/ProjectPortsPanel'
import { DashboardBar } from '../components/shared/DashboardBar'
import { dashboardQuery } from '../queries/dashboard'
import { serverNavigation } from '../utils/shared/serverNavigation'

export function PortsPage() {
  const { data: { inventory, user } } = useSuspenseQuery(dashboardQuery)
  return (
    <div className="dashboard-shell">
      <DashboardBar email={user.email} servers={serverNavigation(inventory)} />
      <main className="dash-main">
        <div className="dash-content">
          <h1 className="sr-only">Используемые порты</h1>
          <ProjectPortsPanel hosts={inventory.hosts} certificates={inventory.certificates} />
        </div>
      </main>
    </div>
  )
}
