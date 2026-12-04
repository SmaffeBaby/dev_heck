import { useSuspenseQuery } from '@tanstack/react-query'
import { CertificatesPanel } from '../components/Certificates/CertificatesPanel'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { dashboardQuery } from '../queries/dashboard'
import { projectNavigation } from '../utils/shared/projectNavigation'

export function CertificatesPage() {
  const { data: { inventory, user } } = useSuspenseQuery(dashboardQuery)
  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={user.email} projects={projectNavigation(inventory.hosts)} />
      <main className="dash-main">
        <div className="dash-content">
          <header className="page-heading"><h1>TLS-сертификаты</h1></header>
          <CertificatesPanel endpoints={inventory.certificates} checkedAt={inventory.updatedAt} />
        </div>
      </main>
    </div>
  )
}
