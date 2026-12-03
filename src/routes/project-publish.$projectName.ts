import { createFileRoute } from '@tanstack/react-router'
import { handlePublishProject } from '../services/projects/publishProject.server'

export const Route = createFileRoute('/project-publish/$projectName')({
  server: { handlers: { POST: ({ params, request }) => handlePublishProject(request, params.projectName) } },
})
