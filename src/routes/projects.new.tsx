import { createFileRoute } from '@tanstack/react-router'
import { NewProjectPage } from '../pages/NewProjectPage'
import { dashboardQuery } from '../queries/dashboard'
import { handleCreateProject } from '../services/projects/devProjects.server'
import { parseCreateProjectSearch } from '../utils/NewProject/createProjectErrors'

export const Route = createFileRoute('/projects/new')({
  validateSearch: parseCreateProjectSearch,
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery).then(() => undefined),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Новый проект · dev_check' }] }),
  server: { handlers: { POST: ({ request }) => handleCreateProject(request) } },
  component: NewProjectPage,
})
