import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { ConsolePage } from '../pages/ConsolePage'
import { getCurrentUser } from '../services/auth/session'
import type { Environment } from '../types/shared/inventory'

export const Route = createFileRoute('/console/$environment')({
  loader: async ({ params }): Promise<{ environment: Environment }> => {
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    if (params.environment !== 'dev' && params.environment !== 'crm') throw notFound()
    return { environment: params.environment }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: ({ loaderData }) => ({ meta: [{ title: `Консоль ${loaderData?.environment === 'crm' ? 'CRM' : 'Dev-projects'} · dev_check` }] }),
  component: ConsolePage,
})
