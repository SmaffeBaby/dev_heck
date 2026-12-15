import { createFileRoute } from '@tanstack/react-router'
import { backendRequest } from '../../services/backend/client.server'

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => {
        try {
          return await backendRequest('/api/health', { signal: AbortSignal.timeout(4000) })
        } catch {
          return Response.json({ status: 'unavailable' }, {
            status: 503, headers: { 'Cache-Control': 'no-store' },
          })
        }
      },
    },
  },
})
