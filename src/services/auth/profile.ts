import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getGitHubConnection } from './githubAccount.server'
import { getCurrentUser } from './session'

export const getProfile = createServerFn({ method: 'GET' }).handler(async () => {
  const user = await getCurrentUser()
  if (!user) throw redirect({ to: '/login' })
  const { enabled, canSetUp, installationUrl, status, account } = await getGitHubConnection(user.id)
  return { email: user.email, github: { enabled, canSetUp, installationUrl, status, login: account?.login } }
})
