import { createFileRoute } from '@tanstack/react-router'
import { NewProjectPage } from '../pages/NewProjectPage'
import { getDashboard } from '../services/inventory/dashboard'
import { handleCreateProject } from '../services/projects/devProjects.server'
import { parseCreateProjectSearch } from '../utils/NewProject/createProjectErrors'
import { projectNavigation } from '../utils/shared/projectNavigation'

export const Route = createFileRoute('/projects/new')({
  validateSearch: parseCreateProjectSearch,
  loader: async () => {
    const { user, inventory } = await getDashboard()
    return { email: user.email, projects: projectNavigation(inventory.hosts) }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Новый проект · dev_check' }] }),
  server: { handlers: { POST: ({ request }) => handleCreateProject(request) } },
  component: NewProjectPage,
})
