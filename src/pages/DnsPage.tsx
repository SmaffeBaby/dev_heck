import { useSuspenseQuery } from '@tanstack/react-query'
import { DnsRecordsPanel } from '../components/Dns/DnsRecordsPanel'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { dashboardQuery } from '../queries/dashboard'
import { dnsZone } from '../types/shared/dns'
import { serverNavigation } from '../utils/shared/serverNavigation'

export function DnsPage() {
  const { data: { inventory, user } } = useSuspenseQuery(dashboardQuery)
  const names = inventory.hosts.flatMap(host => host.projects.flatMap(project => {
    const name = project.publishedUrl && URL.parse(project.publishedUrl)?.hostname
    return name && name.endsWith(`.${dnsZone}`) ? [name] : []
  }))
  const projectNames = Array.from(new Set(names)).sort().slice(0, 200)

  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={user.email} servers={serverNavigation(inventory.hosts)} />
      <main className="dash-main">
        <div className="dash-content">
          <header className="page-heading">
            <div><h1>DNS-записи</h1><p>{dnsZone} · проверка через Google Public DNS</p></div>
          </header>
          <DnsRecordsPanel projectNames={projectNames} />
        </div>
      </main>
    </div>
  )
}
