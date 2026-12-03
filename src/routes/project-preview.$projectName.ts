import { createFileRoute } from '@tanstack/react-router'
import { handleProjectPreview } from '../services/projects/devProjects.server'

export const Route = createFileRoute('/project-preview/$projectName')({
  server: { handlers: { GET: ({ params }) => handleProjectPreview(params.projectName) } },
})
