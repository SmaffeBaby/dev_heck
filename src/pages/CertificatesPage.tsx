import { getRouteApi } from '@tanstack/react-router'
import { CertificatesPanel } from '../components/Certificates/CertificatesPanel'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { projectNavigation } from '../utils/shared/projectNavigation'

const route = getRouteApi('/certificates')

export function CertificatesPage() {
  const { inventory, user } = route.useLoaderData()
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
