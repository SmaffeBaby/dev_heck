import { createFileRoute, redirect } from '@tanstack/react-router'
import { NewProjectPage } from '../pages/NewProjectPage'
import { getCurrentUser } from '../services/auth/session'
import { handleCreateProject } from '../services/projects/devProjects.server'
import { parseCreateProjectSearch } from '../utils/NewProject/createProjectErrors'

export const Route = createFileRoute('/projects/new')({
  validateSearch: parseCreateProjectSearch,
  loader: async () => {
    const user = await getCurrentUser()
    if (!user) throw redirect({ to: '/login' })
    return { email: user.email }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Новый проект · dev_check' }] }),
  server: { handlers: { POST: ({ request }) => handleCreateProject(request) } },
  component: NewProjectPage,
})
