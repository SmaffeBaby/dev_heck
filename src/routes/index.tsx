import { createFileRoute } from '@tanstack/react-router'
import { DashboardPage } from '../pages/DashboardPage'
import { getDashboard } from '../services/inventory/dashboard'

export const Route = createFileRoute('/')({
  loader: () => getDashboard(),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Обзор сервера · dev_check' }] }),
  component: DashboardPage,
})
