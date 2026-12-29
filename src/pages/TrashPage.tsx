import { getRouteApi } from '@tanstack/react-router'
import { DashboardBar } from '../components/shared/DashboardBar'
import { TrashPanel } from '../components/Trash/TrashPanel'

const route = getRouteApi('/trash')

export function TrashPage() {
  const { email, entries, servers } = route.useLoaderData()
  const { result } = route.useSearch()
  return (
    <div className="dashboard-shell">
      <DashboardBar email={email} servers={servers} />
      <main className="dash-main">
        <div className="dash-content">
          <h1 className="sr-only">Корзина</h1>
          <p className="section-context"><code>~/dev-projects/.trash</code> · Dev-ВМ</p>
          <TrashPanel entries={entries} result={result} />
        </div>
      </main>
    </div>
  )
}
