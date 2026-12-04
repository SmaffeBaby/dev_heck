import { createFileRoute } from '@tanstack/react-router'
import { handleGitHubAccount } from '../services/auth/githubAccount.server'

export const Route = createFileRoute('/github/account')({
  server: { handlers: { POST: ({ request }) => handleGitHubAccount(request) } },
})
