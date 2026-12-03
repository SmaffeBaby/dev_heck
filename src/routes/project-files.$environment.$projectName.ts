import { createFileRoute } from '@tanstack/react-router'
import { projectFiles } from '../services/projects/projectFiles.server'

export const Route = createFileRoute('/project-files/$environment/$projectName')({
  server: {
    handlers: {
      GET: ({ request, params }) => projectFiles(request, params.environment, params.projectName),
      PUT: ({ request, params }) => projectFiles(request, params.environment, params.projectName),
    },
  },
})
