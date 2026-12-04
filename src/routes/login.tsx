import { createFileRoute, redirect } from '@tanstack/react-router'
import { LoginPage } from '../pages/LoginPage'
import { handleLogin } from '../services/auth/login.server'
import { getCurrentUser } from '../services/auth/session'
import { parseLoginSearch } from '../utils/Login/loginErrors'

export const Route = createFileRoute('/login')({
  validateSearch: parseLoginSearch,
  beforeLoad: async ({ context }) => {
    if (await getCurrentUser()) throw redirect({ to: '/' })
    context.queryClient.clear()
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Вход · dev_check' }] }),
  server: { handlers: { POST: ({ request }) => handleLogin(request) } },
  component: LoginPage,
})
