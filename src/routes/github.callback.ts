import { createFileRoute } from '@tanstack/react-router'
import { handleGitHubCallback } from '../services/auth/githubAccount.server'

export const Route = createFileRoute('/github/callback')({
  server: { handlers: { GET: ({ request }) => handleGitHubCallback(request) } },
})
