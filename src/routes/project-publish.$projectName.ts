import { createFileRoute } from '@tanstack/react-router'
import { handlePublishProject } from '../services/projects/publishProject.server'

export const Route = createFileRoute('/project-publish/$projectName')({
  server: { handlers: {
    GET: ({ params, request }) => handlePublishProject(request, params.projectName),
    POST: ({ params, request }) => handlePublishProject(request, params.projectName),
  } },
})
