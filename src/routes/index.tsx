import { createFileRoute } from '@tanstack/react-router'
import { DashboardPage } from '../pages/DashboardPage'
import { dashboardQuery } from '../queries/dashboard'
import type { Environment } from '../types/shared/inventory'
import { isProjectName } from '../utils/shared/projectName'

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): { removed?: string; server?: Environment } => ({
    removed: isProjectName(search.removed) ? search.removed : undefined,
    server: search.server === 'dev' || search.server === 'crm' ? search.server : undefined,
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery).then(() => undefined),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Обзор сервера · dev_check' }] }),
  component: DashboardPage,
})
