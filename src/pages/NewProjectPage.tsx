import { getRouteApi, Link } from '@tanstack/react-router'
import { ArrowLeft, LayoutGrid } from 'lucide-react'
import { CreateProjectForm } from '../components/NewProject/CreateProjectForm'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'

const route = getRouteApi('/projects/new')

export function NewProjectPage() {
  const { email } = route.useLoaderData()
  const { error, name } = route.useSearch()
  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={email}>
        <nav className="dash-nav" aria-label="Навигация по панели">
          <Link className="cert-nav-link" to="/"><LayoutGrid size={18} /> Обзор сервера</Link>
        </nav>
      </DashboardSidebar>
      <main className="dash-main">
        <div className="dash-content">
          <Link to="/" className="project-back"><ArrowLeft size={16} /> Все проекты</Link>
          <header className="page-heading"><div><h1>Новый проект</h1><p>Dev-projects · dev-ubuntu-01</p></div></header>
          <CreateProjectForm error={error} name={name} />
        </div>
      </main>
    </div>
  )
}
