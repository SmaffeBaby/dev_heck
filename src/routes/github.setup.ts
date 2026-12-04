import { createFileRoute } from '@tanstack/react-router'
import { finishGitHubAppSetup, startGitHubAppSetup } from '../services/auth/githubAppSetup.server'

export const Route = createFileRoute('/github/setup')({
  server: {
    handlers: {
      GET: ({ request }) => finishGitHubAppSetup(request),
      POST: ({ request }) => startGitHubAppSetup(request),
    },
  },
})
