import { createFileRoute } from '@tanstack/react-router'
import { DashboardPage } from '../pages/DashboardPage'
import { dashboardQuery } from '../queries/dashboard'
import { isProjectName } from '../utils/shared/projectName'

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): { removed?: string } => isProjectName(search.removed) ? { removed: search.removed } : {},
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery).then(() => undefined),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Обзор сервера · dev_check' }] }),
  component: DashboardPage,
})
