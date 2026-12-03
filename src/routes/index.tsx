import { createFileRoute } from '@tanstack/react-router'
import { ServerDashboard } from '../components/ServerDashboard'
import { getDashboard } from '../lib/dashboard'

export const Route = createFileRoute('/')({
  loader: () => getDashboard(),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Обзор сервера · dev_check' }] }),
  component: DashboardPage,
})

function DashboardPage() {
  const { inventory, user } = Route.useLoaderData()
  return <ServerDashboard inventory={inventory} email={user.email} />
}
