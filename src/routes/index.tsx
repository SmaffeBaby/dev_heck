import { createFileRoute } from '@tanstack/react-router'
import { DashboardPage } from '../pages/DashboardPage'
import { getDashboard } from '../services/inventory/dashboard'
import { isProjectName } from '../utils/shared/projectName'

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): { removed?: string } => isProjectName(search.removed) ? { removed: search.removed } : {},
  loader: () => getDashboard(),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Обзор сервера · dev_check' }] }),
  component: DashboardPage,
})
