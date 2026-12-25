import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { CreateProjectForm } from '../components/NewProject/CreateProjectForm'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { dashboardQuery } from '../queries/dashboard'

import { serverNavigation } from '../utils/shared/serverNavigation'

const route = getRouteApi('/projects/new')

export function NewProjectPage() {
  const { data: { inventory, user } } = useSuspenseQuery(dashboardQuery)
  const { error, name } = route.useSearch()
  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={user.email} servers={serverNavigation(inventory)} />
      <main className="dash-main">
        <div className="dash-content">
          <Link to="/" search={{ tab: 'projects' }} className="project-back"><ArrowLeft size={16} /> Все проекты</Link>
          <header className="page-heading"><div><h1>Новый проект</h1><p>Dev-projects · dev-ubuntu-01</p></div></header>
          <CreateProjectForm error={error} name={name} />
        </div>
      </main>
    </div>
  )
}
