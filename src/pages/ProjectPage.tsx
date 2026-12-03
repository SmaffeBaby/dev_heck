import { Link } from '@tanstack/react-router'
import { ArrowLeft, Box, Braces, CircleAlert, Folder, LayoutGrid, Server, ShieldCheck } from 'lucide-react'
import { DeleteProjectDialog } from '../components/Project/DeleteProjectDialog'
import { ProjectContainers } from '../components/Project/ProjectContainers'
import { ProjectPublication } from '../components/Project/ProjectPublication'
import { ProjectOverview } from '../components/Project/ProjectOverview'
import { ProjectStack } from '../components/Project/ProjectStack'
import { DashboardSidebar } from '../components/shared/DashboardSidebar'
import { useProjectPage } from '../composables/Project/useProjectPage'
import { deleteProjectErrors } from '../utils/Project/deleteProject'
import { isProjectName } from '../utils/shared/projectName'

export function ProjectPage() {
  const { email, host, project, projectName, tab, section, deleteError } = useProjectPage()

  const hasPreview = project?.hasPreview && isProjectName(projectName)

  return (
    <div className="dashboard-shell">
      <DashboardSidebar email={email}>
        <nav className="dash-nav" aria-label="Навигация по панели">
          <h2>Панель</h2>
          <Link className="cert-nav-link" to="/"><LayoutGrid size={18} /> Обзор сервера</Link>
          <Link className="cert-nav-link" to="/" hash="certificates"><ShieldCheck size={18} /> Сертификаты</Link>
        </nav>
      </DashboardSidebar>
      <main className="dash-main">
        <div className="dash-content">
          <Link to="/" className="project-back"><ArrowLeft size={16} /> Все проекты</Link>
          <header className="page-heading project-heading">
            <div>
              <h1>{projectName}</h1>
              <div className="project-context"><span><Server size={15} /> {host.label} · {host.hostname}</span>{project && <code><Folder size={15} /> {project.path}</code>}</div>
            </div>
            {project && host.id === 'dev' && isProjectName(projectName) && <DeleteProjectDialog key={projectName} name={projectName} />}
          </header>
          {deleteError && <p className="dash-alert" role="alert"><CircleAlert size={18} /> {deleteProjectErrors[deleteError]}</p>}
          {project ? (
            <>
              <nav className="project-tabs" aria-label="Разделы проекта">
                <Link from="/projects/$environment/$projectName" to="." search={{}} activeOptions={{ exact: true }} aria-current={tab === 'overview' ? 'page' : undefined}><LayoutGrid size={17} /> Обзор</Link>
                <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'containers' }} activeOptions={{ exact: true }} aria-current={tab === 'containers' ? 'page' : undefined}><Box size={17} /> Контейнеры</Link>
                <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'stack', section }} activeOptions={{ exact: true }} aria-current={tab === 'stack' ? 'page' : undefined}><Braces size={17} /> Стек</Link>
                {hasPreview && <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'publish' }} activeOptions={{ exact: true }} aria-current={tab === 'publish' ? 'page' : undefined}><ShieldCheck size={17} /> Публикация</Link>}
              </nav>
              {(tab === 'overview' || (tab === 'publish' && !hasPreview)) && <ProjectOverview project={project} />}
              {tab === 'containers' && <ProjectContainers project={project} />}
              {tab === 'publish' && hasPreview && <ProjectPublication key={projectName} name={projectName} />}
              {tab === 'stack' && <ProjectStack project={project} section={section} />}
            </>
          ) : <p className="project-empty">Данные окружения пока недоступны.</p>}
        </div>
      </main>
    </div>
  )
}
