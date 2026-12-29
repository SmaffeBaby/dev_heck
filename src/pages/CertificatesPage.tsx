import { useSuspenseQuery } from '@tanstack/react-query'
import { CertificatesPanel } from '../components/Certificates/CertificatesPanel'
import { DashboardBar } from '../components/shared/DashboardBar'
import { dashboardQuery } from '../queries/dashboard'
import { serverNavigation } from '../utils/shared/serverNavigation'

export function CertificatesPage() {
  const { data: { inventory, user } } = useSuspenseQuery(dashboardQuery)
  return (
    <div className="dashboard-shell">
      <DashboardBar email={user.email} servers={serverNavigation(inventory)} />
      <main className="dash-main">
        <div className="dash-content">
          <h1 className="sr-only">TLS-сертификаты</h1>
          <CertificatesPanel endpoints={inventory.certificates} checkedAt={inventory.updatedAt} />
        </div>
      </main>
    </div>
  )
}
