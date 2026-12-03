import { getRouteApi } from '@tanstack/react-router'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { TrashPanel } from '../components/Trash/TrashPanel'

const route = getRouteApi('/trash')

export function TrashPage() {
  const { email, entries, projects } = route.useLoaderData()
  const { result } = route.useSearch()
  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={email} projects={projects} />
      <main className="dash-main">
        <div className="dash-content">
          <header className="page-heading"><div><h1>Корзина</h1><p><code>~/dev-projects/.trash</code> · Dev-ВМ</p></div></header>
          <TrashPanel entries={entries} result={result} />
        </div>
      </main>
    </div>
  )
}
