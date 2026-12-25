import { ClientOnly, createFileRoute, redirect } from '@tanstack/react-router'
import { Suspense } from 'react'
import { DashboardPage, DashboardPending } from '../pages/DashboardPage'
import { getCurrentUser } from '../services/auth/session'
import type { Environment } from '../types/shared/inventory'
import { isProjectName } from '../utils/shared/projectName'

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): { removed?: string; server?: Environment; tab?: 'projects' | 'backups' } => ({
    tab: search.tab === 'projects' || search.tab === 'backups' ? search.tab : undefined,
    removed: isProjectName(search.removed) ? search.removed : undefined,
    server: search.server === 'dev' || search.server === 'crm' ? search.server : undefined,
  }),
  beforeLoad: async () => {
    const user = await getCurrentUser()
    if (!user) throw redirect({ to: '/login' })
    return { dashboardEmail: user.email }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Обзор сервера · dev_check' }] }),
  component: DashboardRoute,
})

function DashboardRoute() {
  const { dashboardEmail } = Route.useRouteContext()
  const { server } = Route.useSearch()
  const pending = <DashboardPending email={dashboardEmail} server={server} />
  return (
    <ClientOnly fallback={pending}>
      <Suspense fallback={pending}><DashboardPage /></Suspense>
    </ClientOnly>
  )
}
