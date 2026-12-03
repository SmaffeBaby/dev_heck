import { createFileRoute } from '@tanstack/react-router'
import { handleDeleteProject } from '../services/projects/deleteProject.server'

export const Route = createFileRoute('/project-delete/$projectName')({
  server: { handlers: { POST: ({ params, request }) => handleDeleteProject(request, params.projectName) } },
})
