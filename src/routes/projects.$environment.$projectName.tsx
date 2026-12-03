import { createFileRoute, notFound } from '@tanstack/react-router'
import { ProjectNotFoundPage } from '../pages/ProjectNotFoundPage'
import { ProjectPage } from '../pages/ProjectPage'
import { getDashboard } from '../services/inventory/dashboard'
import { parseProjectSearch } from '../utils/Project/projectTabs'
import { projectNavigation } from '../utils/shared/projectNavigation'

export const Route = createFileRoute('/projects/$environment/$projectName')({
  validateSearch: parseProjectSearch,
  loader: async ({ params }) => {
    const { user, inventory } = await getDashboard()
    const host = inventory.hosts.find(host => host.id === params.environment)
    if (!host) throw notFound()
    const project = host.projects.find(project => project.name === params.projectName)
    if (host.available && !project) throw notFound()
    return { email: user.email, project, projects: projectNavigation(inventory.hosts), host: { id: host.id, label: host.label, hostname: host.hostname } }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: ({ params }) => ({ meta: [{ title: `${params.projectName} · dev_check` }] }),
  notFoundComponent: ProjectNotFoundPage,
  component: ProjectPage,
})
