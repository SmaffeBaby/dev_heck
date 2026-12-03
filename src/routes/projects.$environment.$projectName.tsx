import { createFileRoute, notFound } from '@tanstack/react-router'
import { ProjectNotFoundPage } from '../pages/ProjectNotFoundPage'
import { ProjectPage } from '../pages/ProjectPage'
import { getDashboard } from '../services/inventory/dashboard'
import { getDeploymentAccess } from '../services/projects/deploymentAccess'
import { parseProjectSearch } from '../utils/Project/projectTabs'
import { projectNavigation } from '../utils/shared/projectNavigation'

export const Route = createFileRoute('/projects/$environment/$projectName')({
  validateSearch: parseProjectSearch,
  loaderDeps: ({ search }) => ({ prompts: search.tab === 'prompts' }),
  loader: async ({ params, deps }) => {
    const { user, inventory } = await getDashboard()
    const host = inventory.hosts.find(host => host.id === params.environment)
    if (!host) throw notFound()
    const project = host.projects.find(project => project.name === params.projectName)
    if (host.available && !project) throw notFound()
    const deploymentAccess = deps.prompts && project ? await getDeploymentAccess() : {}
    return { email: user.email, project, deploymentAccess, projects: projectNavigation(inventory.hosts), host: { id: host.id, label: host.label, hostname: host.hostname } }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: ({ params }) => ({ meta: [{ title: `${params.projectName} · dev_check` }] }),
  notFoundComponent: ProjectNotFoundPage,
  component: ProjectPage,
})
