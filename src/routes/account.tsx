import { createFileRoute } from '@tanstack/react-router'
import { AccountPage } from '../pages/AccountPage'
import { getProfile } from '../services/auth/profile'
import { isGitHubConnectionMessage } from '../utils/shared/githubConnection'

export const Route = createFileRoute('/account')({
  validateSearch: (search: Record<string, unknown>) =>
    isGitHubConnectionMessage(search.github) ? { github: search.github } : {},
  loader: () => getProfile(),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Настройки профиля · dev_check' }] }),
  component: AccountPage,
})
