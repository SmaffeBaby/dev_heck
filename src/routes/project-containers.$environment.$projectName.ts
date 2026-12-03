import { createFileRoute } from '@tanstack/react-router'
import { changeProjectContainers, listProjectContainers } from '../services/projects/containerActions.server'

export const Route = createFileRoute('/project-containers/$environment/$projectName')({
  server: {
    handlers: {
      GET: ({ params }) => listProjectContainers(params.environment, params.projectName),
      POST: ({ request, params }) => changeProjectContainers(request, params.environment, params.projectName),
    },
  },
})
