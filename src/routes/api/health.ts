import { createFileRoute } from '@tanstack/react-router'
import { getSupabaseServerConfig } from '../../services/supabase/client.server'

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => {
        let healthy: boolean

        try {
          const { url, publishableKey } = getSupabaseServerConfig()
          const response = await fetch(`${url.replace(/\/$/, '')}/auth/v1/health`, {
            headers: { apikey: publishableKey },
            signal: AbortSignal.timeout(3000),
          })
          healthy = response.ok
          await response.body?.cancel()
        } catch {
          healthy = false
        }

        return Response.json({ status: healthy ? 'ok' : 'unavailable' }, {
          status: healthy ? 200 : 503,
          headers: { 'Cache-Control': 'no-store' },
        })
      },
    },
  },
})
