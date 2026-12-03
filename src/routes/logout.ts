import { createFileRoute } from '@tanstack/react-router'
import { handleLogout } from '../services/auth/logout.server'

export const Route = createFileRoute('/logout')({
  server: { handlers: { POST: ({ request }) => handleLogout(request) } },
})
