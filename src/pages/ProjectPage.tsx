import { GlassLayer } from '../components/liquid-glass/glass-layer'
import { GlassButton } from '../components/liquid-glass/glass-button'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, Braces, CircleAlert, ExternalLink, FileText, Folder, FolderOpen, LayoutGrid, Package, Server, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { DeleteProjectDialog } from '../components/Project/DeleteProjectDialog'
import { ProjectContainers } from '../components/Project/ProjectContainers'
import { ProjectFiles } from '../components/Project/ProjectFiles'
import { ProjectGit } from '../components/Project/ProjectGit'
import { ProjectPowerSwitch } from '../components/Project/ProjectPowerSwitch'
import { ProjectPublication } from '../components/Project/ProjectPublication'
import { ProjectPrompts } from '../components/Project/ProjectPrompts'
import { ProjectOverview } from '../components/Project/ProjectOverview'
import { ProjectReleases } from '../components/Project/ProjectReleases'
import { ProjectStack } from '../components/Project/ProjectStack'
import { DashboardBar } from '../components/shared/DashboardBar'
import { DockerIcon } from '../components/shared/DockerIcon'
import { GitHubIcon } from '../components/shared/GitHubIcon'
import { ProjectFavicon } from '../components/shared/ProjectFavicon'
import { useContainerActions } from '../composables/Project/useContainerActions'
import { useProjectPage } from '../composables/Project/useProjectPage'
import { dashboardProjectMetadataQuery, dashboardQuery } from '../queries/dashboard'
import { ProjectNotFoundPage } from './ProjectNotFoundPage'
import type { Host } from '../types/shared/inventory'
import { isManagedPublicProject, publicProjectUrl } from '../utils/Project/publication'
import { deleteProjectErrors } from '../utils/Project/deleteProject'
import { isProjectName } from '../utils/shared/projectName'

export function ProjectPage() {
  const data = useProjectPage()
  const { host, project, projectName } = data
  if (!host || (host.available && !project)) return <ProjectNotFoundPage />
  return <ProjectPageContent key={`${host.id}/${projectName}`} {...data} host={host} />
}

function ProjectPageContent({ email, host, project, metadata, siteUrl, servers, projectName, tab: requestedTab, section, deleteError }: ReturnType<typeof useProjectPage> & { host: Host }) {
  const queryClient = useQueryClient()
  const [justPublished, setJustPublished] = useState<string>()
  const publishedUrl = host.id === 'dev' ? justPublished ?? project?.publishedUrl : project?.publishedUrl

  const canPublish = host.id === 'dev' && project?.hasPreview && isProjectName(projectName) && !isManagedPublicProject(projectName)
  const tab = requestedTab === 'publish' && !canPublish ? 'overview' : requestedTab
  const canControl = Boolean(project && !project.managedDeployment
    && (host.id === 'dev' ? isProjectName(projectName) : projectName === 'magnat'))
  const actions = useContainerActions(host.id, projectName, canControl || Boolean(project && tab === 'containers'))
  const containerError = actions.batch?.error ?? (actions.batch?.summary?.failed ? 'Не удалось переключить все контейнеры.' : undefined)

  return (
    <div className="dashboard-shell">
      <DashboardBar email={email} servers={servers} />
      <main className="dash-main">
        <div className="dash-content">
          <Link to="/" search={{ tab: 'projects' }} className="project-back"><ArrowLeft size={16} /> Все проекты</Link>
          <header className="page-heading project-heading">
            <div className="project-heading-main">
              <h1>
                {metadata?.favicon && <ProjectFavicon src={metadata.favicon} size={32} />}
                <span>{projectName}</span>
              </h1>
              {metadata?.description && <p className="project-heading-description">{metadata.description}</p>}
              <div className="project-context"><span><Server size={15} /> {host.label} · {host.hostname}</span>{project && <code><Folder size={15} /> {project.path}</code>}</div>
            </div>
            <div className="project-controls">
              {publishedUrl && <GlassButton asChild material="tinted" size="sm"><a className="project-primary" href={publishedUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Открыть сайт</a></GlassButton>}
              {project && !project.managedDeployment && host.id === 'dev' && isProjectName(projectName) && <DeleteProjectDialog key={projectName} name={projectName} />}
            </div>
          </header>
          {deleteError && <p className="dash-alert" role="alert"><CircleAlert size={18} /> {deleteProjectErrors[deleteError]} {deleteError === 'active' && <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'containers' }}>К контейнерам</Link>}</p>}
          {project ? (
            <>
              <nav className="project-tabs" aria-label="Разделы проекта" data-glass-host="">
                <GlassLayer surface="frosted" swell={false} />
                <Link from="/projects/$environment/$projectName" to="." search={{}} activeOptions={{ exact: true }} aria-current={tab === 'overview' ? 'page' : undefined}><LayoutGrid size={17} /> Обзор</Link>
                <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'git' }} activeOptions={{ exact: true }} aria-current={tab === 'git' ? 'page' : undefined}><GitHubIcon size={17} /> Git-проекта</Link>
                <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'containers' }} activeOptions={{ exact: true }} aria-current={tab === 'containers' ? 'page' : undefined}><DockerIcon size={17} /> Контейнеры</Link>
                <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'releases' }} activeOptions={{ exact: true }} aria-current={tab === 'releases' ? 'page' : undefined}><Package size={17} /> Релизы</Link>
                <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'files' }} activeOptions={{ exact: true }} aria-current={tab === 'files' ? 'page' : undefined}><FolderOpen size={17} /> Файлы проекта</Link>
                <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'stack', section }} activeOptions={{ exact: true }} aria-current={tab === 'stack' ? 'page' : undefined}><Braces size={17} /> Стек</Link>
                <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'prompts' }} activeOptions={{ exact: true }} aria-current={tab === 'prompts' ? 'page' : undefined}><FileText size={17} /> Промты</Link>
                {canPublish && <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'publish' }} activeOptions={{ exact: true }} aria-current={tab === 'publish' ? 'page' : undefined}><ShieldCheck size={17} /> Публикация</Link>}
                {canControl && <ProjectPowerSwitch actions={actions} />}
              </nav>
              {tab !== 'containers' && containerError && (
                <p className="dash-alert" role="alert">
                  <CircleAlert size={18} /> {containerError}
                  <Link from="/projects/$environment/$projectName" to="." search={{ tab: 'containers' }}>К контейнерам</Link>
                </p>
              )}
              {tab === 'overview' && <ProjectOverview project={project} environment={host.id} websiteUrl={publishedUrl ?? siteUrl} ramTotalBytes={host.memory?.totalBytes} cpuInfo={host.cpuInfo} />}
              {tab === 'git' && <ProjectGit key={`${host.id}/${projectName}`} environment={host.id} project={projectName} />}
              {tab === 'containers' && <ProjectContainers actions={actions} project={project} />}
              {tab === 'releases' && <ProjectReleases environment={host.id} project={project.name} />}
              {tab === 'files' && <ProjectFiles key={`${host.id}/${projectName}`} environment={host.id} name={projectName} />}
              {tab === 'publish' && canPublish && <ProjectPublication key={projectName} name={projectName} published={publishedUrl === publicProjectUrl(projectName)} onPublished={(url) => {
                setJustPublished(url)
                void queryClient.invalidateQueries({ queryKey: dashboardQuery.queryKey }).then(() =>
                  queryClient.invalidateQueries({ queryKey: dashboardProjectMetadataQuery.queryKey }),
                )
              }} />}
              {tab === 'stack' && <ProjectStack project={project} section={section} />}
              {tab === 'prompts' && <ProjectPrompts key={`${host.id}/${projectName}`} project={project} environment={host.id} />}
            </>
          ) : <p className="project-empty">Данные окружения пока недоступны.</p>}
        </div>
      </main>
    </div>
  )
}
